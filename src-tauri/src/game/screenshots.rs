//! One screenshots folder. The client's screenshots folder is a link to the Minecraft
//! Launcher's (.minecraft\screenshots), so the player's old screenshots are in the client and
//! new ones land next to them. Screenshots the client took in its own folder before move there.
//! Screenshots in the player's other installs (Modrinth App, Prism Launcher, CurseForge…) are
//! copied in once each: one the player deletes in the client stays deleted.

use std::path::{Path, PathBuf};

use super::options::{read_record, same_file, write_record};
use crate::paths::Paths;

/// The other installs' screenshots that have been copied in, one path per line (in the
/// launcher's state folder).
const GIVEN: &str = "screenshots-given.txt";

/// What `share` did.
#[derive(Debug, Default, PartialEq)]
pub struct Shared {
    /// The folder the client's screenshots folder now links to, when it was linked this time.
    pub linked: Option<PathBuf>,
    /// How many of the client's own screenshots moved into that folder.
    pub moved: usize,
    /// How many screenshots came over from other installs.
    pub copied: usize,
}

/// A link (a junction on Windows) rather than a folder of its own.
fn is_link(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_symlink())
}

/// `name` in `dir`, or the first of `name_2`, `name_3`… that's free.
fn free_name(dir: &Path, name: &std::ffi::OsStr) -> PathBuf {
    let first = dir.join(name);
    if std::fs::symlink_metadata(&first).is_err() {
        return first;
    }
    let path = Path::new(name);
    let stem = path.file_stem().unwrap_or(name).to_string_lossy();
    let ext = path.extension().map(|ext| format!(".{}", ext.to_string_lossy())).unwrap_or_default();
    (2..).map(|n| dir.join(format!("{stem}_{n}{ext}"))).find(|path| std::fs::symlink_metadata(path).is_err()).unwrap()
}

fn move_into(from: &Path, dir: &Path) -> std::io::Result<()> {
    let to = free_name(dir, from.file_name().unwrap_or_default());
    if std::fs::rename(from, &to).is_ok() {
        return Ok(());
    }
    // Another drive, or Windows' per-app folder redirection: copy, then remove.
    if from.is_dir() {
        std::fs::create_dir_all(&to)?;
        for entry in std::fs::read_dir(from)?.flatten() {
            move_into(&entry.path(), &to)?;
        }
        std::fs::remove_dir(from)
    } else {
        std::fs::copy(from, &to)?;
        std::fs::remove_file(from)
    }
}

#[cfg(windows)]
fn link(target: &Path, link: &Path) -> std::io::Result<()> {
    junction::create(target, link)
}

#[cfg(unix)]
fn link(target: &Path, link: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(target, link)
}

/// Links the client's screenshots folder to `minecraft`'s (the Minecraft Launcher's game
/// folder, when the player has one), moving what the client's folder held into it. A folder
/// the player linked somewhere themselves stays theirs. Then copies in the screenshots of the
/// other game folders in `others` that haven't come over yet.
pub fn share(paths: &Paths, minecraft: Option<&Path>, others: &[PathBuf]) -> std::io::Result<Shared> {
    let ours = paths.instance().join("screenshots");
    let mut shared = Shared::default();
    if let Some(minecraft) = minecraft.filter(|dir| dir.is_dir() && !same_file(dir, &paths.instance())) {
        let target = minecraft.join("screenshots");
        if !is_link(&ours) && !same_file(&ours, &target) {
            std::fs::create_dir_all(&target)?;
            if ours.is_dir() {
                for entry in std::fs::read_dir(&ours)?.flatten() {
                    move_into(&entry.path(), &target)?;
                    shared.moved += 1;
                }
                std::fs::remove_dir(&ours)?;
            }
            link(&target, &ours)?;
            shared.linked = Some(target);
        }
    }

    std::fs::create_dir_all(&ours)?;
    let record = paths.state().join(GIVEN);
    let mut given = read_record(&record);
    let before = given.len();
    for other in others.iter().map(|dir| dir.join("screenshots")) {
        if same_file(&other, &ours) || minecraft.is_some_and(|dir| same_file(&other, &dir.join("screenshots"))) {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&other) else { continue };
        for entry in entries.flatten() {
            let from = entry.path();
            if !entry.file_type().is_ok_and(|kind| kind.is_file()) || !given.insert(from.to_string_lossy().into_owned()) {
                continue;
            }
            let name = entry.file_name();
            let same = std::fs::metadata(ours.join(&name)).is_ok_and(|meta| entry.metadata().is_ok_and(|theirs| theirs.len() == meta.len()));
            if !same {
                std::fs::copy(&from, free_name(&ours, &name))?;
                shared.copied += 1;
            }
        }
    }
    if given.len() != before {
        write_record(&record, &given)?;
    }
    Ok(shared)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("cuc-screenshots-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            // Remove the link first, so removing the folder never follows it.
            let _ = std::fs::remove_dir(self.0.join("data").join("instance").join("screenshots"));
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    }

    #[test]
    fn links_to_the_launchers_folder_and_copies_the_rest_once() {
        let dir = TempDir::new("share");
        let paths = Paths::new(dir.0.join("data"));
        paths.ensure().unwrap();
        let minecraft = dir.0.join("minecraft");
        write(&minecraft.join("screenshots").join("old.png"), "old");
        write(&minecraft.join("screenshots").join("same.png"), "vanilla");
        write(&paths.instance().join("screenshots").join("client.png"), "client");
        write(&paths.instance().join("screenshots").join("same.png"), "client's");
        let prism = dir.0.join("prism");
        write(&prism.join("screenshots").join("prism.png"), "prism");
        write(&prism.join("screenshots").join("old.png"), "old");

        let shared = share(&paths, Some(&minecraft), &[minecraft.clone(), prism.clone()]).unwrap();
        assert_eq!(shared, Shared { linked: Some(minecraft.join("screenshots")), moved: 2, copied: 1 });
        assert!(is_link(&paths.instance().join("screenshots")));
        let all = ["client.png", "old.png", "prism.png", "same.png", "same_2.png"];
        assert_eq!(names(&paths.instance().join("screenshots")), all);
        assert_eq!(names(&minecraft.join("screenshots")), all);

        // Already linked, and a copied screenshot the player deleted stays deleted.
        std::fs::remove_file(minecraft.join("screenshots").join("prism.png")).unwrap();
        assert_eq!(share(&paths, Some(&minecraft), &[minecraft.clone(), prism.clone()]).unwrap(), Shared::default());
        assert!(!minecraft.join("screenshots").join("prism.png").exists());

        // A new one in another install comes over.
        write(&prism.join("screenshots").join("new.png"), "new");
        assert_eq!(share(&paths, Some(&minecraft), &[minecraft.clone(), prism]).unwrap().copied, 1);
    }

    #[test]
    fn without_the_minecraft_launcher_the_client_keeps_its_own_folder() {
        let dir = TempDir::new("own");
        let paths = Paths::new(dir.0.join("data"));
        paths.ensure().unwrap();
        let prism = dir.0.join("prism");
        write(&prism.join("screenshots").join("prism.png"), "prism");
        let shared = share(&paths, Some(&dir.0.join("no-minecraft")), &[prism]).unwrap();
        assert_eq!(shared, Shared { linked: None, moved: 0, copied: 1 });
        assert!(!is_link(&paths.instance().join("screenshots")));
        assert_eq!(names(&paths.instance().join("screenshots")), ["prism.png"]);
    }
}
