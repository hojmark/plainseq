//! Updates an app installed by `install.sh` from its GitHub releases. The page only ever names a version,
//! and only an archive signed with the release key for that version replaces the app.

use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use semver::Version;

const PUBLIC_KEY: &str = include_str!("../../plainseq-linux.key.pub");
const REPOSITORY: Option<&str> = option_env!("VITE_REPOSITORY");
const RELEASE: Option<&str> = option_env!("VITE_RELEASE");
const LIMIT: u64 = 200 * 1024 * 1024;

/// Where `install.sh` puts the app, if that is what is running. Read once: after an update the running
/// executable has been replaced, and no longer has this path.
static INSTALLED: LazyLock<Option<PathBuf>> = LazyLock::new(|| {
    let path = PathBuf::from(std::env::var_os("HOME")?).join(".local/bin/plainseq");
    let running = std::env::current_exe().ok()?;
    (running == path.canonicalize().ok()?).then_some(running)
});

/// The version already put in place, so that a second window does not download it again.
static DOWNLOADED: Mutex<Option<String>> = Mutex::new(None);
static RESTART: Mutex<Option<Instant>> = Mutex::new(None);

fn repository() -> Option<&'static str> {
    REPOSITORY.filter(|r| !r.is_empty() && RELEASE.is_some_and(|r| !r.is_empty()))
}

/// Only release builds: a build of one's own is not to be overwritten.
#[tauri::command]
pub fn can_update() -> bool {
    repository().is_some() && INSTALLED.is_some()
}

#[tauri::command(async)]
pub fn check_update() -> Result<String, String> {
    let repository = repository().ok_or("This build cannot be updated")?;
    let body = fetch(&format!("https://api.github.com/repos/{repository}/releases/latest"))?;
    let release: serde_json::Value = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
    let tag = release["tag_name"].as_str().ok_or("GitHub named no release")?;
    Ok(tag.trim_start_matches('v').to_string())
}

#[tauri::command(async)]
pub fn download_update(app: tauri::AppHandle, version: String) -> Result<(), String> {
    let mut downloaded = DOWNLOADED.lock().map_err(|e| e.to_string())?;
    if downloaded.as_deref() == Some(&version) {
        return Ok(());
    }
    let (repository, target) = repository().zip(INSTALLED.as_deref()).ok_or("This build cannot be updated")?;
    let parsed = Version::parse(&version).map_err(|_| "Invalid version")?;
    if parsed <= app.package_info().version {
        return Err(format!("{version} is not newer than this version"));
    }
    let url = format!("https://github.com/{repository}/releases/download/v{version}/{}", archive_name(&version));
    let signature = fetch(&format!("{url}.sig"))?;
    let archive = fetch(&url)?;
    verify(&archive, &String::from_utf8_lossy(&signature), &archive_name(&version), PUBLIC_KEY)?;
    replace(&archive, target, check_libraries)?;
    *downloaded = Some(version);
    Ok(())
}

/// Starts the app again once it has exited, which it does when every window has saved and closed.
#[tauri::command]
pub fn restart_on_exit() {
    if let Ok(mut restart) = RESTART.lock() {
        *restart = Some(Instant::now());
    }
}

pub fn on_exit() {
    // A window that could not save stays open. Closing it much later is not a request to restart.
    let asked = RESTART.lock().ok().and_then(|r| *r).is_some_and(|at| at.elapsed() < Duration::from_secs(30));
    if let (true, Some(path)) = (asked, INSTALLED.as_deref()) {
        if let Err(error) = Command::new(path).spawn() {
            eprintln!("Could not restart: {error}");
        }
    }
}

fn archive_name(version: &str) -> String {
    format!("plainseq-{version}-linux-x86_64.tar.gz")
}

fn fetch(url: &str) -> Result<Vec<u8>, String> {
    use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
    let tls = TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build();
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .tls_config(tls)
        .timeout_global(Some(Duration::from_secs(300)))
        .timeout_connect(Some(Duration::from_secs(15)))
        .build()
        .into();
    let mut response = agent.get(url).header("User-Agent", "Plainseq").call().map_err(|e| match e {
        ureq::Error::StatusCode(code) => format!("GitHub answered {code}"),
        e => e.to_string(),
    })?;
    response.body_mut().with_config().limit(LIMIT).read_to_vec().map_err(|e| e.to_string())
}

/// The key and the signature are as `tauri signer` writes them. The signature also covers the file name,
/// which has the version in it, so that an older release cannot be passed off as a newer one.
fn verify(data: &[u8], signature: &str, name: &str, key: &str) -> Result<(), String> {
    let decode = |text: &str| -> Option<String> {
        String::from_utf8(base64::engine::general_purpose::STANDARD.decode(text.trim()).ok()?).ok()
    };
    let invalid = || "The download is not signed by Plainseq".to_string();
    let key = decode(key).and_then(|k| PublicKey::decode(&k).ok()).ok_or("Invalid public key")?;
    let signature = decode(signature).and_then(|s| Signature::decode(&s).ok()).ok_or_else(invalid)?;
    key.verify(data, &signature, true).map_err(|_| invalid())?;
    let signed = signature.trusted_comment().split('\t').find_map(|part| part.strip_prefix("file:"));
    if signed != Some(name) {
        return Err(format!("The download was signed as {}, not {name}", signed.unwrap_or("nothing")));
    }
    Ok(())
}

/// Puts the executable in the archive in place of `target`, or leaves `target` as it is.
fn replace(archive: &[u8], target: &Path, check: fn(&Path) -> Result<(), String>) -> Result<(), String> {
    let failed = |e: std::io::Error| format!("Could not install: {e}");
    let mut entries = tar::Archive::new(flate2::read::GzDecoder::new(archive));
    let mut binary = Vec::new();
    for entry in entries.entries().map_err(failed)? {
        let mut entry = entry.map_err(failed)?;
        if entry.path().map_err(failed)? == Path::new("plainseq") && entry.header().entry_type().is_file() {
            entry.read_to_end(&mut binary).map_err(failed)?;
        }
    }
    if binary.is_empty() {
        return Err("The download has no app in it".into());
    }
    // Next to the target, as only a rename within a file system is atomic.
    let new = target.with_file_name(format!(".plainseq-update-{}", std::process::id()));
    let result = (|| {
        let mut file = std::fs::File::create(&new).map_err(failed)?;
        file.write_all(&binary).map_err(failed)?;
        file.set_permissions(std::fs::Permissions::from_mode(0o755)).map_err(failed)?;
        file.sync_all().map_err(failed)?;
        drop(file);
        check(&new)?;
        std::fs::rename(&new, target).map_err(failed)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&new);
    }
    result
}

/// A version that cannot start must not replace one that can.
fn check_libraries(binary: &Path) -> Result<(), String> {
    let output = Command::new("ldd").arg(binary).output().map_err(|e| format!("Could not run ldd: {e}"))?;
    let text = String::from_utf8_lossy(&output.stdout).into_owned() + &String::from_utf8_lossy(&output.stderr);
    let missing: Vec<&str> = text.lines().filter(|l| l.contains("not found")).map(str::trim).collect();
    if missing.is_empty() {
        Ok(())
    } else {
        Err(format!("The new version needs libraries that are missing: {}", missing.join(", ")))
    }
}

#[cfg(test)]
mod tests;
