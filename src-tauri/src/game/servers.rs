//! The player's server list. Before every launch, the servers in the player's other Minecraft
//! installs (their servers.dat, newest first) that the client's list doesn't have yet are added
//! to the end of it, with their names and icons. Each address comes over once: a server the
//! player removes in the client stays removed, and a server added in another install later
//! still comes over.

use std::collections::BTreeSet;
use std::path::Path;

use super::nbt::{self, Tag};
use super::options::{read_record, same_file, write_record, Found};
use crate::paths::Paths;
use crate::sync::write_atomic;

/// The addresses that have come over, or that the client already had, one per line (in the
/// launcher's state folder).
const GIVEN: &str = "servers-given.txt";

const COMPOUND: u8 = 10;

/// An address the way Minecraft treats it: case doesn't matter and 25565 is the default port.
fn address(ip: &str) -> String {
    let ip = ip.trim().to_ascii_lowercase();
    ip.strip_suffix(":25565").map(str::to_string).unwrap_or(ip)
}

fn read_list(path: &Path) -> Option<Tag> {
    let root = nbt::read(&std::fs::read(path).ok()?).ok()?;
    matches!(root.get("servers"), Some(Tag::List(..)) | None).then_some(root)
}

fn servers(root: &Tag) -> &[Tag] {
    match root.get("servers") {
        Some(Tag::List(_, servers)) => servers,
        _ => &[],
    }
}

/// The server's address, unless Minecraft keeps it out of the list (`hidden`, for a server
/// joined through Quick Play).
fn shown_address(server: &Tag) -> Option<String> {
    if matches!(server.get("hidden"), Some(Tag::Byte(hidden)) if *hidden != 0) {
        return None;
    }
    Some(address(&server.get("ip")?.as_str()?)).filter(|ip| !ip.is_empty())
}

/// Adds the other installs' servers the client's list doesn't have. Returns the names of the
/// servers it added.
pub fn bring_over(paths: &Paths, others: &[Found]) -> std::io::Result<Vec<String>> {
    let file = paths.instance().join("servers.dat");
    let mut root = match std::fs::metadata(&file) {
        Ok(_) => match read_list(&file) {
            Some(root) => root,
            // A file Minecraft can't read either is left alone.
            None => return Ok(Vec::new()),
        },
        Err(_) => Tag::Compound(Vec::new()),
    };
    let record = paths.state().join(GIVEN);
    let mut given = read_record(&record);
    let before = given.len();

    let mut have: BTreeSet<String> = servers(&root).iter().filter_map(shown_address).collect();
    given.extend(have.iter().cloned());
    let mut added = Vec::new();
    let mut new_servers = Vec::new();
    for other in others.iter().filter(|other| !same_file(&other.path, &file)) {
        let Some(theirs) = read_list(&other.path) else { continue };
        for server in servers(&theirs) {
            let Some(ip) = shown_address(server) else { continue };
            if have.contains(&ip) || !given.insert(ip.clone()) {
                continue;
            }
            have.insert(ip.clone());
            added.push(server.get("name").and_then(Tag::as_str).filter(|name| !name.trim().is_empty()).unwrap_or(ip));
            new_servers.push(server.clone());
        }
    }

    if !new_servers.is_empty() {
        match root.get_mut("servers") {
            Some(Tag::List(kind, list)) => {
                *kind = COMPOUND;
                list.extend(new_servers);
            }
            _ => root.insert("servers", Tag::List(COMPOUND, new_servers)),
        }
        write_atomic(&file, &nbt::write(&root))?;
    }
    if given.len() != before {
        write_record(&record, &given)?;
    }
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::time::UNIX_EPOCH;

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("cuc-servers-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn paths(&self) -> Paths {
            let paths = Paths::new(self.0.join("data"));
            paths.ensure().unwrap();
            paths
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn server(name: &str, ip: &str) -> Tag {
        Tag::Compound(vec![(b"name".to_vec(), Tag::string(name)), (b"ip".to_vec(), Tag::string(ip)), (b"icon".to_vec(), Tag::string("iVBOR"))])
    }

    fn write_list(path: &Path, list: Vec<Tag>) -> Found {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, nbt::write(&Tag::Compound(vec![(b"servers".to_vec(), Tag::List(COMPOUND, list))]))).unwrap();
        Found { path: path.to_path_buf(), label: "other".to_string(), modified: UNIX_EPOCH }
    }

    fn names(paths: &Paths) -> Vec<String> {
        let root = read_list(&paths.instance().join("servers.dat")).unwrap();
        servers(&root).iter().map(|server| server.get("name").and_then(Tag::as_str).unwrap()).collect()
    }

    #[test]
    fn adds_the_servers_the_client_lacks_once() {
        let dir = TempDir::new("once");
        let paths = dir.paths();
        write_list(&paths.instance().join("servers.dat"), vec![server("CubeCraft", "play.cubecraft.net")]);
        let mut hidden = server("Quick Play", "quick.example");
        hidden.insert("hidden", Tag::Byte(1));
        let vanilla = write_list(
            &dir.0.join("minecraft").join("servers.dat"),
            vec![server("Cube again", "Play.CubeCraft.net:25565"), server("Hypixel", "mc.hypixel.net"), hidden],
        );
        let lunar = write_list(&dir.0.join("lunar").join("servers.dat"), vec![server("Hypixel (Lunar)", "mc.hypixel.net"), server("Mineplex", "us.mineplex.com")]);

        let added = bring_over(&paths, &[vanilla.clone(), lunar.clone()]).unwrap();
        assert_eq!(added, ["Hypixel", "Mineplex"]);
        assert_eq!(names(&paths), ["CubeCraft", "Hypixel", "Mineplex"]);
        let root = read_list(&paths.instance().join("servers.dat")).unwrap();
        assert_eq!(servers(&root)[1].get("icon"), Some(&Tag::string("iVBOR")));

        // The player removes one in the client: it stays removed.
        write_list(&paths.instance().join("servers.dat"), vec![server("CubeCraft", "play.cubecraft.net"), server("Mineplex", "us.mineplex.com")]);
        assert!(bring_over(&paths, &[vanilla.clone(), lunar.clone()]).unwrap().is_empty());
        assert_eq!(names(&paths), ["CubeCraft", "Mineplex"]);

        // One added in another install later still comes over.
        let vanilla = write_list(&dir.0.join("minecraft").join("servers.dat"), vec![server("Hypixel", "mc.hypixel.net"), server("New", "new.example")]);
        assert_eq!(bring_over(&paths, &[vanilla, lunar]).unwrap(), ["New"]);
    }

    #[test]
    fn starts_a_list_when_the_client_has_none_and_leaves_a_broken_one() {
        let dir = TempDir::new("none");
        let paths = dir.paths();
        let vanilla = write_list(&dir.0.join("minecraft").join("servers.dat"), vec![server("Hypixel", "mc.hypixel.net")]);
        assert_eq!(bring_over(&paths, std::slice::from_ref(&vanilla)).unwrap(), ["Hypixel"]);
        assert_eq!(names(&paths), ["Hypixel"]);

        let dir = TempDir::new("broken");
        let paths = dir.paths();
        std::fs::write(paths.instance().join("servers.dat"), b"broken").unwrap();
        let vanilla = write_list(&dir.0.join("minecraft").join("servers.dat"), vec![server("Hypixel", "mc.hypixel.net")]);
        assert!(bring_over(&paths, &[vanilla]).unwrap().is_empty());
        assert_eq!(std::fs::read(paths.instance().join("servers.dat")).unwrap(), b"broken");
    }
}
