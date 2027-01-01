use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};

#[derive(serde::Serialize)]
pub struct FileInfo {
    path: String,
    mtime: u64,
}

/// Logseq's settings, and Plainseq's own.
const CONFIGS: [&str; 2] = ["logseq/config.edn", "logseq/config-plainseq.edn"];

/// Only the parts of a graph that the app uses are reachable.
fn resolve(root: &str, path: &str) -> Result<PathBuf, String> {
    let plain = Path::new(path)
        .components()
        .all(|c| matches!(c, Component::Normal(_)));
    let allowed = path.starts_with("journals/")
        || path.starts_with("pages/")
        || CONFIGS.contains(&path);
    if plain && allowed {
        Ok(Path::new(root).join(path))
    } else {
        Err(format!("Path not allowed: {path}"))
    }
}

/// Images and other attachments, which are not text.
fn resolve_asset(root: &str, path: &str) -> Result<PathBuf, String> {
    let plain = Path::new(path)
        .components()
        .all(|c| matches!(c, Component::Normal(_)));
    if plain && path.starts_with("assets/") {
        Ok(Path::new(root).join(path))
    } else {
        Err(format!("Path not allowed: {path}"))
    }
}

fn mtime(path: &Path) -> Result<u64, String> {
    let modified = fs::metadata(path)
        .and_then(|m| m.modified())
        .map_err(|e| e.to_string())?;
    let since = modified.duration_since(UNIX_EPOCH).unwrap_or_default();
    // Microseconds still fit exactly in a JavaScript number.
    Ok(since.as_micros() as u64)
}

fn walk(dir: &Path, prefix: &str, out: &mut Vec<FileInfo>) -> Result<(), String> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("{}: {e}", dir.display())),
    };
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            walk(&path, &format!("{prefix}{name}/"), out)?;
        } else if name.ends_with(".md") {
            // A file may vanish while syncing.
            if let Ok(mtime) = mtime(&path) {
                out.push(FileInfo { path: format!("{prefix}{name}"), mtime });
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn list_files(root: String) -> Result<Vec<FileInfo>, String> {
    let root = Path::new(&root);
    // An unmounted or moved graph must not look like an empty one.
    if !root.is_dir() {
        return Err(format!("Not a folder: {}", root.display()));
    }
    let mut out = Vec::new();
    walk(&root.join("journals"), "journals/", &mut out)?;
    walk(&root.join("pages"), "pages/", &mut out)?;
    for name in CONFIGS {
        let config = root.join(name);
        if config.is_file() {
            out.push(FileInfo { path: name.into(), mtime: mtime(&config)? });
        }
    }
    Ok(out)
}

#[derive(serde::Serialize)]
pub struct AssetInfo {
    path: String,
    mtime: u64,
    size: u64,
}

fn walk_assets(dir: &Path, prefix: &str, out: &mut Vec<AssetInfo>) -> Result<(), String> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("{}: {e}", dir.display())),
    };
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            walk_assets(&path, &format!("{prefix}{name}/"), out)?;
        } else if let (Ok(metadata), Ok(mtime)) = (fs::metadata(&path), mtime(&path)) {
            out.push(AssetInfo { path: format!("{prefix}{name}"), mtime, size: metadata.len() });
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn list_assets(root: String) -> Result<Vec<AssetInfo>, String> {
    let mut out = Vec::new();
    walk_assets(&Path::new(&root).join("assets"), "assets/", &mut out)?;
    Ok(out)
}

/// Opens an attachment in the app the system has for it.
#[tauri::command]
pub async fn open_asset(root: String, path: String) -> Result<(), String> {
    let file = resolve_asset(&root, &path)?;
    tauri_plugin_opener::open_path(file, None::<&str>).map_err(|e| e.to_string())
}

/// Names of the visible subfolders, for the folder browser on Android.
#[tauri::command]
pub async fn list_dirs(path: String) -> Result<Vec<String>, String> {
    let mut names: Vec<String> = fs::read_dir(&path)
        .map_err(|e| format!("{path}: {e}"))?
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| !name.starts_with('.'))
        .collect();
    names.sort_by_key(|name| name.to_lowercase());
    Ok(names)
}

#[tauri::command]
pub async fn read_file(root: String, path: String) -> Result<String, String> {
    fs::read_to_string(resolve(&root, &path)?).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_asset(root: String, path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = fs::read(resolve_asset(&root, &path)?).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// The body is a line of JSON with `root` and `path`, followed by the file.
#[tauri::command]
pub async fn write_asset(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    #[derive(serde::Deserialize)]
    struct Header {
        root: String,
        path: String,
    }
    // Android cannot pass raw bytes, and sends them as a list of numbers.
    let from_json;
    let body: &[u8] = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes,
        tauri::ipc::InvokeBody::Json(value) => {
            from_json = serde_json::from_value::<Vec<u8>>(value.clone()).map_err(|e| e.to_string())?;
            &from_json
        }
    };
    let end = body.iter().position(|&b| b == b'\n').ok_or("Invalid request")?;
    let header: Header = serde_json::from_slice(&body[..end]).map_err(|e| e.to_string())?;
    create(&resolve_asset(&header.root, &header.path)?, &body[end + 1..])
}

/// Writes a new file, and never over an existing one.
fn create(path: &Path, content: &[u8]) -> Result<(), String> {
    fs::create_dir_all(path.parent().ok_or("Invalid path")?).map_err(|e| e.to_string())?;
    let mut file = fs::File::create_new(path).map_err(|e| e.to_string())?;
    let result = file.write_all(content).and_then(|()| file.sync_all());
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn recycle_asset(root: String, path: String) -> Result<(), String> {
    recycle(&root, &path)
}

/// Moves an attachment to `logseq/.recycle/`, named as Logseq does, but never over an existing file.
fn recycle(root: &str, path: &str) -> Result<(), String> {
    discard(root, path, resolve_asset(root, path)?)
}

#[tauri::command]
pub async fn recycle_file(root: String, path: String, expected: String) -> Result<(), String> {
    remove(&root, &path, &expected)
}

/// Pages and journals can be moved, but not the config.
fn note(root: &str, path: &str, expected: Option<&str>) -> Result<PathBuf, String> {
    let file = resolve(root, path)?;
    if !path.ends_with(".md") {
        return Err(format!("Path not allowed: {path}"));
    }
    if let Some(expected) = expected {
        if fs::read_to_string(&file).ok().as_deref() != Some(expected) {
            return Err("conflict".into());
        }
    }
    Ok(file)
}

fn remove(root: &str, path: &str, expected: &str) -> Result<(), String> {
    discard(root, path, note(root, path, Some(expected))?)
}

#[tauri::command]
pub async fn rename_file(root: String, from: String, to: String, expected: String) -> Result<(), String> {
    rename(&root, &from, &to, &expected)
}

fn rename(root: &str, from: &str, to: &str, expected: &str) -> Result<(), String> {
    use std::os::unix::fs::MetadataExt;
    let source = note(root, from, Some(expected))?;
    let target = note(root, to, None)?;
    if let Ok(there) = target.symlink_metadata() {
        // Where names ignore case, as on Android, a change of case finds the file itself.
        let here = source.symlink_metadata().map_err(|e| e.to_string())?;
        let itself = from.to_lowercase() == to.to_lowercase() && (here.dev(), here.ino()) == (there.dev(), there.ino());
        if !itself {
            return Err(format!("Already exists: {to}"));
        }
    }
    fs::rename(source, target).map_err(|e| e.to_string())
}

fn discard(root: &str, path: &str, source: PathBuf) -> Result<(), String> {
    let dir = Path::new(root).join("logseq/.recycle");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let flat = path.replace('/', "_");
    let mut target = dir.join(&flat);
    let mut n = 0;
    while target.symlink_metadata().is_ok() {
        n += 1;
        target = dir.join(format!("{n}_{flat}"));
    }
    fs::rename(source, target).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn write_file(
    root: String,
    path: String,
    expected: Option<String>,
    content: String,
) -> Result<u64, String> {
    write(&resolve(&root, &path)?, expected.as_deref(), &content)
}

fn write(path: &Path, expected: Option<&str>, content: &str) -> Result<u64, String> {
    let current = match fs::read_to_string(path) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(e.to_string()),
    };
    if current.as_deref() != expected {
        return Err("conflict".into());
    }

    // Replace the file in one step, writing through symlinks.
    let target = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let dir = target.parent().ok_or("Invalid path")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let name = target.file_name().ok_or("Invalid path")?.to_string_lossy();
    let temporary = dir.join(format!(".{name}.plainseq.tmp"));

    let result = fs::File::create(&temporary).and_then(|mut file| {
        file.write_all(content.as_bytes())?;
        if let Ok(metadata) = fs::metadata(&target) {
            // Best effort: Android's shared storage does not allow changing permissions.
            let _ = file.set_permissions(metadata.permissions());
        }
        file.sync_all()?;
        fs::rename(&temporary, &target)
    });
    if let Err(e) = result {
        let _ = fs::remove_file(&temporary);
        return Err(e.to_string());
    }
    mtime(&target)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_only_over_expected_content() {
        let dir = std::env::temp_dir().join(format!("plainseq-{}", std::process::id()));
        let path = dir.join("pages/a.md");
        write(&path, None, "one").unwrap();
        assert_eq!(write(&path, None, "two"), Err("conflict".into()));
        write(&path, Some("one"), "two").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "two");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn leaves_other_files_alone() {
        let dir = std::env::temp_dir().join(format!("plainseq-others-{}", std::process::id()));
        let pages = dir.join("pages");
        write(&pages.join("a.md"), None, "a").unwrap();
        write(&pages.join("b.md"), None, "b").unwrap();
        write(&pages.join("a.md"), Some("a"), "changed").unwrap();
        assert_eq!(write(&pages.join("b.md"), Some("stale"), "lost"), Err("conflict".into()));
        assert_eq!(fs::read_to_string(pages.join("b.md")).unwrap(), "b");
        // No temporary files are left behind.
        assert_eq!(fs::read_dir(&pages).unwrap().count(), 2);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn lists_visible_folders_only() {
        let dir = std::env::temp_dir().join(format!("plainseq-dirs-{}", std::process::id()));
        for name in ["beta", "Alpha", ".hidden"] {
            fs::create_dir_all(dir.join(name)).unwrap();
        }
        fs::write(dir.join("file.md"), "").unwrap();
        let listed = tauri::async_runtime::block_on(list_dirs(dir.to_string_lossy().into_owned()));
        assert_eq!(listed.unwrap(), ["Alpha", "beta"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn adds_attachments_without_overwriting() {
        let dir = std::env::temp_dir().join(format!("plainseq-assets-{}", std::process::id()));
        let path = dir.join("assets/a.png");
        create(&path, b"one").unwrap();
        assert!(create(&path, b"two").is_err());
        assert_eq!(fs::read(&path).unwrap(), b"one");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn recycles_attachments_without_overwriting() {
        let dir = std::env::temp_dir().join(format!("plainseq-recycle-{}", std::process::id()));
        let root = dir.to_str().unwrap();
        for content in [b"one", b"two"] {
            create(&dir.join("assets/b/a.png"), content).unwrap();
            recycle(root, "assets/b/a.png").unwrap();
        }
        let recycled = dir.join("logseq/.recycle");
        assert_eq!(fs::read(recycled.join("assets_b_a.png")).unwrap(), b"one");
        assert_eq!(fs::read(recycled.join("1_assets_b_a.png")).unwrap(), b"two");
        assert!(recycle(root, "pages/a.md").is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn lists_attachments_in_subfolders() {
        let dir = std::env::temp_dir().join(format!("plainseq-list-{}", std::process::id()));
        create(&dir.join("assets/b/a.pdf"), b"one").unwrap();
        create(&dir.join("assets/.hidden"), b"").unwrap();
        let listed = tauri::async_runtime::block_on(list_assets(dir.to_string_lossy().into_owned())).unwrap();
        assert_eq!(listed.iter().map(|a| (a.path.as_str(), a.size)).collect::<Vec<_>>(), [("assets/b/a.pdf", 3)]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn moves_notes_without_overwriting() {
        let dir = std::env::temp_dir().join(format!("plainseq-move-{}", std::process::id()));
        let root = dir.to_str().unwrap();
        write(&dir.join("pages/a.md"), None, "a").unwrap();
        write(&dir.join("pages/b.md"), None, "b").unwrap();
        assert!(rename(root, "pages/a.md", "pages/b.md", "a").is_err());
        assert_eq!(rename(root, "pages/a.md", "pages/c.md", "stale"), Err("conflict".into()));
        rename(root, "pages/a.md", "pages/c.md", "a").unwrap();
        assert_eq!(fs::read_to_string(dir.join("pages/c.md")).unwrap(), "a");
        assert_eq!(remove(root, "pages/c.md", "stale"), Err("conflict".into()));
        remove(root, "pages/c.md", "a").unwrap();
        assert!(!dir.join("pages/c.md").exists());
        assert_eq!(fs::read_to_string(dir.join("logseq/.recycle/pages_c.md")).unwrap(), "a");
        assert!(remove(root, "logseq/config.edn", "").is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reaches_only_assets_as_attachments() {
        assert!(resolve_asset("/g", "assets/a.png").is_ok());
        assert!(resolve_asset("/g", "assets/../pages/a.md").is_err());
        assert!(resolve_asset("/g", "pages/a.md").is_err());
        assert!(resolve_asset("/g", "/etc/passwd").is_err());
    }

    #[test]
    fn stays_inside_the_graph() {
        assert!(resolve("/g", "pages/a.md").is_ok());
        assert!(resolve("/g", "logseq/config-plainseq.edn").is_ok());
        assert!(resolve("/g", "logseq/other.edn").is_err());
        assert!(resolve("/g", "pages/../../a").is_err());
        assert!(resolve("/g", "/etc/passwd").is_err());
    }
}
