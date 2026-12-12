//! Folders the client shares with the Minecraft the player already plays: screenshots and
//! resource packs. The client's folder is a link to the Minecraft Launcher's
//! (.minecraft\screenshots, .minecraft\resourcepacks), so the player's old screenshots and packs
//! are in the client and new ones land next to them. What the client had in its own folder
//! before moves there. What the player's other installs (Modrinth App, Prism Launcher,
//! CurseForge…) have in theirs is copied in once each: one the player deletes in the client
//! stays deleted.

use std::path::{Path, PathBuf};

use super::options::{read_record, same_file, write_record};
use crate::paths::Paths;

/// A folder of the game directory that the client shares.
#[derive(Debug, Clone, Copy)]
pub struct Folder {
    /// Its name in a game directory.
    pub name: &'static str,
    /// The other installs' entries that have been copied in, one path per line (in the
    /// launcher's state folder).
    record: &'static str,
    /// Whether folders in it are copied in too (an unzipped resource pack is a folder).
    folders_too: bool,
}

pub const SCREENSHOTS: Folder = Folder { name: "screenshots", record: "screenshots-given.txt", folders_too: false };
pub const RESOURCE_PACKS: Folder = Folder { name: "resourcepacks", record: "resourcepacks-given.txt", folders_too: true };

/// What `share` did.
#[derive(Debug, Default, PartialEq)]
pub struct Shared {
    /// The folder the client's folder now links to, when it was linked this time.
    pub linked: Option<PathBuf>,
    /// How many of the client's own entries moved into that folder.
    pub moved: usize,
    /// How many entries came over from other installs.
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

/// Copies the folder `from` to `to`, following no links inside it.
fn copy_folder(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)?.flatten() {
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy_folder(&entry.path(), &to.join(entry.file_name()))?;
        } else if kind.is_file() {
            std::fs::copy(entry.path(), to.join(entry.file_name()))?;
        }
    }
    Ok(())
}

#[cfg(windows)]
fn link(target: &Path, link: &Path) -> std::io::Result<()> {
    junction::create(target, link)
}

#[cfg(unix)]
fn link(target: &Path, link: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(target, link)
}

/// Links the client's `folder` to `minecraft`'s (the Minecraft Launcher's game folder, when the
/// player has one), moving what the client's folder held into it. A folder the player linked
/// somewhere themselves stays theirs. Then copies in what the other game folders in `others`
/// have in theirs that hasn't come over yet.
pub fn share(paths: &Paths, folder: Folder, minecraft: Option<&Path>, others: &[PathBuf]) -> std::io::Result<Shared> {
    let ours = paths.instance().join(folder.name);
    let mut shared = Shared::default();
    if let Some(minecraft) = minecraft.filter(|dir| dir.is_dir() && !same_file(dir, &paths.instance())) {
        let target = minecraft.join(folder.name);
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
    let record = paths.state().join(folder.record);
    let mut given = read_record(&record);
    let before = given.len();
    for other in others.iter().map(|dir| dir.join(folder.name)) {
        if same_file(&other, &ours) || minecraft.is_some_and(|dir| same_file(&other, &dir.join(folder.name))) {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&other) else { continue };
        for entry in entries.flatten() {
            let from = entry.path();
            let Ok(kind) = entry.file_type() else { continue };
            let copyable = kind.is_file() || (folder.folders_too && kind.is_dir());
            if !copyable || !given.insert(from.to_string_lossy().into_owned()) {
                continue;
            }
            let name = entry.file_name();
            let mine = ours.join(&name);
            if kind.is_dir() {
                if !mine.exists() {
                    copy_folder(&from, &mine)?;
                    shared.copied += 1;
                }
            } else {
                let same = std::fs::metadata(&mine).is_ok_and(|meta| entry.metadata().is_ok_and(|theirs| theirs.len() == meta.len()));
                if !same {
                    std::fs::copy(&from, free_name(&ours, &name))?;
                    shared.copied += 1;
                }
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
            let dir = std::env::temp_dir().join(format!("cuc-shared-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            // Remove the links first, so removing the folder never follows them.
            for folder in [SCREENSHOTS, RESOURCE_PACKS] {
                let _ = std::fs::remove_dir(self.0.join("data").join("instance").join(folder.name));
            }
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
        write(&prism.join("screenshots").join("folder").join("x.png"), "x");

        let shared = share(&paths, SCREENSHOTS, Some(&minecraft), &[minecraft.clone(), prism.clone()]).unwrap();
        assert_eq!(shared, Shared { linked: Some(minecraft.join("screenshots")), moved: 2, copied: 1 });
        assert!(is_link(&paths.instance().join("screenshots")));
        let all = ["client.png", "old.png", "prism.png", "same.png", "same_2.png"];
        assert_eq!(names(&paths.instance().join("screenshots")), all);
        assert_eq!(names(&minecraft.join("screenshots")), all);

        // Already linked, and a copied screenshot the player deleted stays deleted.
        std::fs::remove_file(minecraft.join("screenshots").join("prism.png")).unwrap();
        assert_eq!(share(&paths, SCREENSHOTS, Some(&minecraft), &[minecraft.clone(), prism.clone()]).unwrap(), Shared::default());
        assert!(!minecraft.join("screenshots").join("prism.png").exists());

        // A new one in another install comes over.
        write(&prism.join("screenshots").join("new.png"), "new");
        assert_eq!(share(&paths, SCREENSHOTS, Some(&minecraft), &[minecraft.clone(), prism]).unwrap().copied, 1);
    }

    #[test]
    fn resource_packs_come_over_zipped_and_unzipped() {
        let dir = TempDir::new("packs");
        let paths = Paths::new(dir.0.join("data"));
        paths.ensure().unwrap();
        let minecraft = dir.0.join("minecraft");
        write(&minecraft.join("resourcepacks").join("ocd.zip"), "ocd");
        let modrinth = dir.0.join("modrinth");
        write(&modrinth.join("resourcepacks").join("faithful.zip"), "faithful");
        write(&modrinth.join("resourcepacks").join("ocd.zip"), "ocd");
        write(&modrinth.join("resourcepacks").join("unzipped").join("pack.mcmeta"), "{}");
        write(&modrinth.join("resourcepacks").join("unzipped").join("assets").join("a.png"), "a");

        let shared = share(&paths, RESOURCE_PACKS, Some(&minecraft), &[minecraft.clone(), modrinth.clone()]).unwrap();
        assert_eq!(shared, Shared { linked: Some(minecraft.join("resourcepacks")), moved: 0, copied: 2 });
        let ours = paths.instance().join("resourcepacks");
        assert!(is_link(&ours));
        assert_eq!(names(&ours), ["faithful.zip", "ocd.zip", "unzipped"]);
        assert_eq!(std::fs::read_to_string(ours.join("unzipped").join("assets").join("a.png")).unwrap(), "a");
        assert_eq!(share(&paths, RESOURCE_PACKS, Some(&minecraft), &[minecraft.clone(), modrinth]).unwrap(), Shared::default());
    }

    #[test]
    fn without_the_minecraft_launcher_the_client_keeps_its_own_folder() {
        let dir = TempDir::new("own");
        let paths = Paths::new(dir.0.join("data"));
        paths.ensure().unwrap();
        let prism = dir.0.join("prism");
        write(&prism.join("screenshots").join("prism.png"), "prism");
        let shared = share(&paths, SCREENSHOTS, Some(&dir.0.join("no-minecraft")), &[prism]).unwrap();
        assert_eq!(shared, Shared { linked: None, moved: 0, copied: 1 });
        assert!(!is_link(&paths.instance().join("screenshots")));
        assert_eq!(names(&paths.instance().join("screenshots")), ["prism.png"]);
    }
}
