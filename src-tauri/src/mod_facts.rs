//! What each installed mod's own jar says about itself, for the details on the Mods screen: its
//! icon, description, authors, license and links (from fabric.mod.json), and which of the other
//! installed mods it needs and is needed by. Each jar is read once (pack files by their hash) and
//! remembered for as long as the launcher runs, so opening the Mods screen again costs nothing.
//!
//! Mods are keyed the way the screen's cards are: the pack's id for pack files,
//! `modrinth:<project>` for mods installed from Browse Modrinth, and `jar:mods/<file>` for jars
//! the player put in the folder by hand.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::{BufReader, Cursor, Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::UNIX_EPOCH;

use cuc_manifest::Manifest;
use reqwest::Url;
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Manager};

use crate::auth::encoding::base64;
use crate::error::{Error, Result};
use crate::launcher::Launcher;
use crate::modrinth::InstalledMod;
use crate::paths::{safe_join, Paths};

/// The screen shows icons at 44 pixels; anything bigger than this isn't worth sending to it.
const MAX_ICON_BYTES: u64 = 256 * 1024;
const MAX_JSON_BYTES: u64 = 256 * 1024;
/// Jars inside jars (Fabric API's modules) are read for the mod ids they bring.
const MAX_NESTED_JAR_BYTES: u64 = 16 * 1024 * 1024;
const MAX_NESTING: u32 = 3;
const MAX_DESCRIPTION_CHARS: usize = 2000;
const MAX_PEOPLE: usize = 8;
/// Every mod depends on these, and none of them is a mod in the folder.
const PLATFORM: &[&str] = &["minecraft", "fabricloader", "fabric-loader", "java"];

/// One installed mod, as its jar describes it.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModFacts {
    /// Its Fabric mod id.
    pub mod_id: Option<String>,
    pub name: Option<String>,
    pub version: Option<String>,
    pub description: Option<String>,
    pub authors: Vec<String>,
    pub contributors: Vec<String>,
    pub license: Option<String>,
    pub homepage: Option<String>,
    pub sources: Option<String>,
    pub issues: Option<String>,
    /// The jar's own icon, as a data: URL.
    pub icon: Option<String>,
    /// Other installed mods it needs, by their keys.
    pub needs: Vec<String>,
    /// Installed mods that need it, by their keys.
    pub needed_by: Vec<String>,
}

/// What one jar says, before it's matched up with the other installed mods.
#[derive(Debug, Clone, Default)]
struct JarFacts {
    facts: ModFacts,
    /// Mod ids the jar brings: its own, its `provides`, and those of the jars inside it.
    provides: Vec<String>,
    /// Mod ids it depends on, leaving out Minecraft, Fabric Loader and Java.
    depends: Vec<String>,
}

/// Jars already read, by what identifies their content. None: not a Fabric mod.
type Cache = HashMap<String, Option<Arc<JarFacts>>>;

fn cache() -> MutexGuard<'static, Cache> {
    static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();
    CACHE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner())
}

/// A jar to read: the key the screen knows it by, where it is, and what identifies its content.
struct Jar {
    key: String,
    path: PathBuf,
    identity: String,
}

/// Every installed mod's jar: the pack's (from the download cache, which holds exactly the file
/// the manifest lists, else from the mods folder), those from Modrinth, and the player's own.
fn jars(paths: &Paths, manifest: Option<&Manifest>, from_modrinth: &[InstalledMod]) -> Vec<Jar> {
    let game = paths.instance();
    let mut out = Vec::new();
    let mut known: HashSet<String> = HashSet::new();
    for file in manifest.map(|m| m.files.as_slice()).unwrap_or_default() {
        known.insert(file.path.to_ascii_lowercase());
        let blob = paths.cached_blob(&file.sha512);
        let path = if blob.is_file() { Some(blob) } else { safe_join(&game, &file.path).filter(|p| p.is_file()) };
        if let Some(path) = path {
            out.push(Jar { key: file.id.clone(), path, identity: file.sha512.to_ascii_lowercase() });
        }
    }
    for installed in from_modrinth {
        known.insert(installed.path.to_ascii_lowercase());
        if let Some(path) = safe_join(&game, &installed.path).filter(|p| p.is_file()) {
            out.push(Jar { key: format!("modrinth:{}", installed.project_id), path, identity: installed.sha512.to_ascii_lowercase() });
        }
    }
    let Ok(entries) = std::fs::read_dir(game.join("mods")) else { return out };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let relative = format!("mods/{name}");
        if !name.to_ascii_lowercase().ends_with(".jar") || known.contains(&relative.to_ascii_lowercase()) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
        out.push(Jar { identity: format!("{relative}|{}|{modified}", meta.len()), key: format!("jar:{relative}"), path: entry.path() });
    }
    out
}

fn read_cached(jar: &Jar) -> Option<Arc<JarFacts>> {
    if let Some(known) = cache().get(&jar.identity) {
        return known.clone();
    }
    let read = read_jar(&jar.path).map(Arc::new);
    cache().insert(jar.identity.clone(), read.clone());
    read
}

/// Every installed mod's facts, with what each one needs and is needed by.
fn collect(paths: &Paths, manifest: Option<&Manifest>, from_modrinth: &[InstalledMod]) -> BTreeMap<String, ModFacts> {
    let read: Vec<(String, Arc<JarFacts>)> = jars(paths, manifest, from_modrinth).into_iter().filter_map(|jar| read_cached(&jar).map(|facts| (jar.key, facts))).collect();
    link_up(&read)
}

/// Works out needs and needed-by from the mod ids each jar depends on and brings.
fn link_up(read: &[(String, Arc<JarFacts>)]) -> BTreeMap<String, ModFacts> {
    // Which installed mod brings each mod id. The pack's own files come first and win.
    let mut owner: HashMap<&str, &str> = HashMap::new();
    for (key, jar) in read {
        for id in &jar.provides {
            owner.entry(id.as_str()).or_insert(key.as_str());
        }
    }
    let mut out: BTreeMap<String, ModFacts> = BTreeMap::new();
    for (key, jar) in read {
        let mut facts = jar.facts.clone();
        let mut needs: Vec<String> = jar.depends.iter().filter_map(|id| owner.get(id.as_str())).filter(|k| **k != key.as_str()).map(|k| k.to_string()).collect();
        needs.sort();
        needs.dedup();
        facts.needs = needs;
        out.insert(key.clone(), facts);
    }
    let pairs: Vec<(String, String)> = out.iter().flat_map(|(key, facts)| facts.needs.iter().map(move |needed| (needed.clone(), key.clone()))).collect();
    for (needed, by) in pairs {
        if let Some(facts) = out.get_mut(&needed) {
            facts.needed_by.push(by);
        }
    }
    out
}

// ------------------------------------------------------------------ reading a jar

fn read_jar(path: &Path) -> Option<JarFacts> {
    let file = File::open(path).ok()?;
    let mut archive = zip::ZipArchive::new(BufReader::new(file)).ok()?;
    let json = fabric_json(&mut archive)?;
    let mut provides = brings(&mut archive, &json, 0);
    provides.sort();
    provides.dedup();
    let depends = json
        .get("depends")
        .and_then(Value::as_object)
        .map(|deps| deps.keys().filter(|id| !PLATFORM.contains(&id.as_str())).cloned().collect())
        .unwrap_or_default();
    let contact = json.get("contact").and_then(Value::as_object);
    let sources = link(contact, &["sources", "source", "repo"]).map(|url| url.trim_end_matches(".git").to_string());
    // A homepage that's the source code again says nothing new.
    let homepage = link(contact, &["homepage", "website"]).filter(|home| Some(home.trim_end_matches('/')) != sources.as_deref().map(|s| s.trim_end_matches('/')));
    let facts = ModFacts {
        mod_id: text(&json, "id", 64),
        name: text(&json, "name", 120),
        version: text(&json, "version", 80),
        description: text(&json, "description", MAX_DESCRIPTION_CHARS),
        authors: people(json.get("authors")),
        contributors: people(json.get("contributors")),
        license: license(json.get("license")),
        homepage,
        sources,
        issues: link(contact, &["issues"]),
        icon: icon(&mut archive, json.get("icon")),
        needs: Vec::new(),
        needed_by: Vec::new(),
    };
    Some(JarFacts { facts, provides, depends })
}

fn fabric_json<R: Read + Seek>(archive: &mut zip::ZipArchive<R>) -> Option<Value> {
    let raw = entry(archive, "fabric.mod.json", MAX_JSON_BYTES)?;
    let text = String::from_utf8_lossy(&raw);
    serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')).ok().filter(Value::is_object)
}

/// The mod ids a jar brings: its own id, its `provides`, and those of the jars inside it.
fn brings<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, json: &Value, depth: u32) -> Vec<String> {
    let mut ids: Vec<String> = json.get("id").and_then(Value::as_str).map(str::to_string).into_iter().collect();
    ids.extend(json.get("provides").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str).map(str::to_string));
    if depth >= MAX_NESTING {
        return ids;
    }
    let nested: Vec<String> = json.get("jars").and_then(Value::as_array).into_iter().flatten().filter_map(|jar| jar.get("file")?.as_str()).map(str::to_string).collect();
    for file in nested {
        let Some(bytes) = entry(archive, &file, MAX_NESTED_JAR_BYTES) else { continue };
        let Ok(mut inner) = zip::ZipArchive::new(Cursor::new(bytes)) else { continue };
        // Plain Java libraries bundled in a mod have no fabric.mod.json and bring no mod ids.
        if let Some(inner_json) = fabric_json(&mut inner) {
            ids.extend(brings(&mut inner, &inner_json, depth + 1));
        }
    }
    ids
}

/// An entry's bytes, unless it's missing or bigger than `max`.
fn entry<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, name: &str, max: u64) -> Option<Vec<u8>> {
    let file = archive.by_name(name.trim_start_matches('/')).ok()?;
    if file.size() > max {
        return None;
    }
    let mut data = Vec::with_capacity(file.size() as usize);
    file.take(max + 1).read_to_end(&mut data).ok()?;
    (data.len() as u64 <= max).then_some(data)
}

/// A text field, on one line and no longer than `max` characters.
fn text(json: &Value, field: &str, max: usize) -> Option<String> {
    let value = json.get(field)?.as_str()?;
    let tidy = value.split_whitespace().collect::<Vec<_>>().join(" ");
    (!tidy.is_empty()).then(|| clip(&tidy, max))
}

fn clip(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((at, _)) => format!("{}…", text[..at].trim_end()),
        None => text.to_string(),
    }
}

/// Authors or contributors: plain names, or objects with a `name`.
fn people(value: Option<&Value>) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for person in value.and_then(Value::as_array).into_iter().flatten() {
        let name = match person {
            Value::String(name) => name.as_str(),
            Value::Object(map) => map.get("name").and_then(Value::as_str).unwrap_or_default(),
            _ => "",
        };
        let name = clip(name.trim(), 60);
        if !name.is_empty() && !names.contains(&name) {
            names.push(name);
        }
        if names.len() == MAX_PEOPLE {
            break;
        }
    }
    names
}

/// One license, or several joined with commas.
fn license(value: Option<&Value>) -> Option<String> {
    let names: Vec<&str> = match value? {
        Value::String(one) => vec![one.as_str()],
        Value::Array(many) => many.iter().filter_map(Value::as_str).collect(),
        _ => Vec::new(),
    };
    let joined = names.iter().map(|n| n.trim()).filter(|n| !n.is_empty()).collect::<Vec<_>>().join(", ");
    (!joined.is_empty()).then(|| clip(&joined, 80))
}

/// The first of `keys` that holds a web link the launcher may open.
fn link(contact: Option<&Map<String, Value>>, keys: &[&str]) -> Option<String> {
    let contact = contact?;
    keys.iter().find_map(|key| contact.get(*key)?.as_str().and_then(https_link))
}

/// An https link with a host and no sign-in in it, or nothing.
pub fn https_link(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.len() > 2048 {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    (url.scheme() == "https" && url.host_str().is_some_and(|h| !h.is_empty()) && url.username().is_empty() && url.password().is_none()).then(|| url.to_string())
}

/// The jar's icon as a data: URL. Several sizes: the biggest up to 128 pixels, else the smallest.
fn icon<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, value: Option<&Value>) -> Option<String> {
    let path = match value? {
        Value::String(path) => path.clone(),
        Value::Object(sizes) => {
            let mut sized: Vec<(u32, &str)> = sizes.iter().filter_map(|(size, path)| Some((size.parse().ok()?, path.as_str()?))).collect();
            sized.sort();
            let fitting = sized.iter().rev().find(|(size, _)| *size <= 128).or_else(|| sized.first());
            fitting?.1.to_string()
        }
        _ => return None,
    };
    let bytes = entry(archive, &path, MAX_ICON_BYTES)?;
    // Only PNGs: the screen draws nothing it can't trust to be a picture.
    bytes.starts_with(b"\x89PNG\r\n\x1a\n").then(|| format!("data:image/png;base64,{}", base64(&bytes)))
}

// ------------------------------------------------------------------ command

/// What every installed mod's jar says about itself, for the Mods screen's details.
#[tauri::command]
pub async fn mod_details(app: AppHandle) -> Result<BTreeMap<String, ModFacts>> {
    let launcher = app.state::<Launcher>();
    let manifest = launcher.installed_manifest();
    let paths = launcher.paths().clone();
    let from_modrinth = crate::modrinth::installed(&paths);
    tauri::async_runtime::spawn_blocking(move || collect(&paths, manifest.as_deref(), &from_modrinth))
        .await
        .map_err(|error| Error::Message(format!("Couldn't read the mods: {error}")))
}

/// Opens a web page from a mod's details (its source code, its issues) in the player's browser.
#[tauri::command]
pub fn open_link(app: AppHandle, url: String) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    let url = https_link(&url).ok_or_else(|| Error::Message("Only https links can be opened from here.".into()))?;
    app.opener().open_url(url, None::<&str>).map_err(|error| Error::Message(format!("Couldn't open your browser: {error}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn jar(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut buffer);
            for (name, bytes) in entries {
                writer.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                writer.write_all(bytes).unwrap();
            }
            writer.finish().unwrap();
        }
        buffer.into_inner()
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nnot really a picture";

    fn temp(name: &str, bytes: &[u8]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("cuc-facts-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }

    #[test]
    fn reads_what_a_jar_says_about_itself() {
        let json = br#"{
          "schemaVersion": 1, "id": "zoomy", "version": "2.1.0+mc26.3", "name": "Zoomy",
          "description": "Zoom in\nwith a key.",
          "authors": ["Ann", {"name": "Bo", "contact": {}}, "Ann"],
          "contributors": [{"name": "Cy"}],
          "license": ["MIT", "CC0-1.0"],
          "contact": {"homepage": "https://example.com/zoomy/", "sources": "https://github.com/x/zoomy.git", "issues": "http://insecure.example.com/issues"},
          "icon": {"16": "assets/zoomy/small.png", "128": "assets/zoomy/icon.png", "512": "assets/zoomy/huge.png"},
          "depends": {"minecraft": "~26.3", "fabricloader": "*", "fabric-api": "*", "yacl": ">=3"},
          "provides": ["zoom"],
          "jars": [{"file": "META-INF/jars/inner.jar"}]
        }"#;
        let inner = jar(&[("fabric.mod.json", br#"{"schemaVersion":1,"id":"zoomy-core","version":"1"}"#)]);
        let bytes = jar(&[("fabric.mod.json", json), ("assets/zoomy/icon.png", PNG), ("META-INF/jars/inner.jar", &inner)]);
        let read = read_jar(&temp("zoomy.jar", &bytes)).expect("a Fabric mod");
        let f = &read.facts;
        assert_eq!(f.mod_id.as_deref(), Some("zoomy"));
        assert_eq!(f.name.as_deref(), Some("Zoomy"));
        assert_eq!(f.description.as_deref(), Some("Zoom in with a key."), "on one line");
        assert_eq!(f.authors, ["Ann", "Bo"]);
        assert_eq!(f.contributors, ["Cy"]);
        assert_eq!(f.license.as_deref(), Some("MIT, CC0-1.0"));
        assert_eq!(f.homepage.as_deref(), Some("https://example.com/zoomy/"));
        assert_eq!(f.sources.as_deref(), Some("https://github.com/x/zoomy"), "without .git");
        assert_eq!(f.issues, None, "only https links");
        assert_eq!(f.icon.as_deref(), Some(format!("data:image/png;base64,{}", base64(PNG)).as_str()), "the 128 pixel icon");
        assert_eq!(read.provides, ["zoom", "zoomy", "zoomy-core"]);
        assert_eq!(read.depends.iter().map(String::as_str).collect::<HashSet<_>>(), HashSet::from(["fabric-api", "yacl"]));
    }

    #[test]
    fn skips_jars_that_arent_fabric_mods_and_icons_that_arent_pngs() {
        assert!(read_jar(&temp("plain.jar", &jar(&[("META-INF/MANIFEST.MF", b"Manifest-Version: 1.0\n")]))).is_none());
        let json = br#"{"schemaVersion":1,"id":"odd","version":"1","icon":"icon.gif","contact":{"homepage":"https://same.example/x","sources":"https://same.example/x/"}}"#;
        let read = read_jar(&temp("odd.jar", &jar(&[("fabric.mod.json", json), ("icon.gif", b"GIF89a")]))).unwrap();
        assert_eq!(read.facts.icon, None);
        assert_eq!(read.facts.homepage, None, "a homepage that's the source code again is left out");
        assert_eq!(read.facts.sources.as_deref(), Some("https://same.example/x/"));
    }

    #[test]
    fn works_out_what_each_mod_needs_and_is_needed_by() {
        let facts = |provides: &[&str], depends: &[&str]| {
            Arc::new(JarFacts { facts: ModFacts::default(), provides: provides.iter().map(|s| s.to_string()).collect(), depends: depends.iter().map(|s| s.to_string()).collect() })
        };
        let read = vec![
            ("fabric-api".to_string(), facts(&["fabric-api", "fabric-rendering-v1"], &[])),
            ("cloth-config".to_string(), facts(&["cloth-config", "cloth-config2"], &["fabric-api"])),
            ("bars".to_string(), facts(&["status-effect-bars"], &["cloth-config2", "fabric-rendering-v1", "mixinextras"])),
            ("jar:mods/mine.jar".to_string(), facts(&["mine"], &["status-effect-bars"])),
        ];
        let linked = link_up(&read);
        assert_eq!(linked["bars"].needs, ["cloth-config", "fabric-api"], "module ids map to the mod that brings them; unknown ids are skipped");
        assert_eq!(linked["fabric-api"].needed_by, ["bars", "cloth-config"]);
        assert_eq!(linked["bars"].needed_by, ["jar:mods/mine.jar"]);
        assert!(linked["fabric-api"].needs.is_empty());
    }

    #[test]
    fn opens_only_https_links() {
        assert_eq!(https_link(" https://github.com/x/y ").as_deref(), Some("https://github.com/x/y"));
        for bad in ["http://github.com/x", "file:///C:/Windows", "javascript:alert(1)", "https://user:pass@example.com/", "https://", "not a url"] {
            assert_eq!(https_link(bad), None, "{bad}");
        }
    }

    #[test]
    fn clips_long_text() {
        assert_eq!(clip("abcdef", 3), "abc…");
        assert_eq!(clip("abc", 3), "abc");
        assert_eq!(clip("åäöü", 2), "åä…");
    }
}
