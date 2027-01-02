use super::*;

const ARCHIVE: &[u8] = include_bytes!("fixtures/plainseq-9.0.0-linux-x86_64.tar.gz");
const SIGNATURE: &str = include_str!("fixtures/plainseq-9.0.0-linux-x86_64.tar.gz.sig");
const KEY: &str = include_str!("fixtures/key.pub");

fn installed(test: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("plainseq-update-{test}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("plainseq"), "old").unwrap();
    dir.join("plainseq")
}

fn untouched(target: &Path) {
    assert_eq!(std::fs::read_to_string(target).unwrap(), "old");
    assert_eq!(std::fs::read_dir(target.parent().unwrap()).unwrap().count(), 1);
}

#[test]
fn accepts_a_signed_archive_only_as_its_version() {
    let name = archive_name("9.0.0");
    verify(ARCHIVE, SIGNATURE, &name, KEY).unwrap();
    assert!(verify(ARCHIVE, SIGNATURE, &archive_name("9.1.0"), KEY).is_err());
    assert!(verify(&ARCHIVE[1..], SIGNATURE, &name, KEY).is_err());
    assert!(verify(ARCHIVE, "", &name, KEY).is_err());
    // Signed, but not with the release key.
    assert!(verify(ARCHIVE, SIGNATURE, &name, PUBLIC_KEY).is_err());
}

#[test]
fn replaces_the_app() {
    let target = installed("replaces");
    replace(ARCHIVE, &target, check_libraries).unwrap();
    assert_eq!(std::fs::read_to_string(&target).unwrap(), "#!/bin/sh\necho new\n");
    assert_eq!(std::fs::metadata(&target).unwrap().permissions().mode() & 0o777, 0o755);
    assert_eq!(std::fs::read_dir(target.parent().unwrap()).unwrap().count(), 1);
}

#[test]
fn keeps_the_app_if_the_new_one_cannot_start() {
    let target = installed("libraries");
    assert!(replace(ARCHIVE, &target, |_| Err("missing".into())).is_err());
    untouched(&target);
}

#[test]
fn keeps_the_app_if_the_archive_is_broken() {
    let target = installed("broken");
    assert!(replace(&ARCHIVE[..ARCHIVE.len() / 2], &target, check_libraries).is_err());
    assert!(replace(b"nonsense", &target, check_libraries).is_err());
    untouched(&target);
}

#[test]
fn keeps_the_app_if_the_folder_cannot_be_written() {
    let target = installed("readonly");
    let dir = target.parent().unwrap();
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o555)).unwrap();
    let result = replace(ARCHIVE, &target, check_libraries);
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(result.is_err());
    untouched(&target);
}

/// Run by the release workflow, so that nothing is published that installed apps would reject.
#[test]
#[ignore = "needs SIGNED_ARCHIVE"]
fn released_archive_is_accepted() {
    let path = PathBuf::from(std::env::var("SIGNED_ARCHIVE").unwrap());
    let signature = std::fs::read_to_string(format!("{}.sig", path.display())).unwrap();
    let name = path.file_name().unwrap().to_str().unwrap();
    verify(&std::fs::read(&path).unwrap(), &signature, name, PUBLIC_KEY).unwrap();
}
