//! Minecraft's options.txt. Before every launch the launcher marks the game's welcome screen
//! (the narrator, accessibility and language questions) as done, so Minecraft opens on its
//! title screen. On a player's first launch it also brings over the settings of the Minecraft
//! they already play: keybinds, video, sound and language. The pack's own defaults (the pack
//! owner's settings, in config/cubeutilityclient/default-options.txt) fill in the rest, like
//! the keys for the pack's mods, or everything for a player with no other Minecraft. Keys that
//! arrive later, with a mod a pack update brings, are handed out once by `give_pack_keys`. A few
//! settings are the pack's call even when a player's own settings come over (`PACK_DECIDES`).

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::paths::Paths;
use crate::sync::write_atomic;

/// While this isn't `false`, Minecraft opens on its welcome screen.
const WELCOME_KEY: &str = "onboardAccessibility";

/// Resource pack choices name pack files in the other install's own folder, which aren't here.
const NOT_COPIED: &[&str] = &["resourcePacks", "incompatibleResourcePacks"];

/// The pack's default settings, inside the game folder (a pack config file).
const PACK_DEFAULTS: &str = "config/cubeutilityclient/default-options.txt";

/// The pack keys this player has been given, or already had set their own way, one per line
/// (in the launcher's state folder). Each is only ever handed out once.
const KEYS_GIVEN: &str = "pack-keys-given.txt";

/// How options.txt writes a key with nothing on it.
const UNBOUND: &str = "key.keyboard.unknown";

/// Settings the pack decides, even for players whose own settings came over. Minecraft's
/// Inactivity FPS Limit starts on "afk", which drops the game to 30 frames a second after a
/// minute without input and to 10 after ten; the pack keeps it on "minimized", so the client
/// never slows down while someone is idle.
const PACK_DECIDES: &[&str] = &["inactivityFpsLimit"];

/// The `PACK_DECIDES` settings this player has been given, one per line (in the launcher's
/// state folder). Each is set only once, so a player who changes it afterwards keeps theirs.
const SETTINGS_GIVEN: &str = "pack-settings-given.txt";

/// options.txt as ordered `key:value` lines. Values can hold colons too (`lastServer`), so a
/// line splits at its first one, the way Minecraft reads it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Options {
    lines: Vec<(String, String)>,
}

impl Options {
    pub fn parse(text: &str) -> Self {
        let lines = text
            .lines()
            .filter_map(|line| line.split_once(':'))
            .filter(|(key, _)| !key.is_empty())
            .map(|(key, value)| (key.to_string(), value.to_string()))
            .collect();
        Self { lines }
    }

    pub fn get(&self, key: &str) -> Option<&str> {
        self.lines.iter().find(|(k, _)| k == key).map(|(_, value)| value.as_str())
    }

    pub fn set(&mut self, key: &str, value: &str) {
        match self.lines.iter_mut().find(|(k, _)| k == key) {
            Some((_, old)) => *old = value.to_string(),
            None => self.lines.push((key.to_string(), value.to_string())),
        }
    }

    pub fn remove(&mut self, key: &str) {
        self.lines.retain(|(k, _)| k != key);
    }

    pub fn to_text(&self) -> String {
        self.lines.iter().map(|(key, value)| format!("{key}:{value}\n")).collect()
    }
}

/// The options.txt of another Minecraft install on this PC.
#[derive(Debug, Clone, PartialEq)]
pub struct Found {
    pub path: PathBuf,
    /// Where it's from, like "Minecraft Launcher" or "Modrinth App · Fabulously Optimized".
    pub label: String,
    pub modified: SystemTime,
}

/// The settings files of the player's other Minecraft installs, newest first: the Minecraft
/// Launcher (its own folder and its profiles' game folders), Modrinth App, Prism Launcher,
/// CurseForge and Lunar Client. Mods keep files called options.txt in their config folders
/// too, so only game folders are looked at.
pub fn find_others(appdata: &Path, home: &Path) -> Vec<Found> {
    find_in(appdata, home, "options.txt")
}

/// The file called `name` in each of the player's other Minecraft game folders (the ones
/// `find_others` looks in), newest first. servers.dat lives next to options.txt.
pub fn find_in(appdata: &Path, home: &Path, name: &str) -> Vec<Found> {
    let mut found: Vec<Found> = Vec::new();
    for (dir, label) in game_dirs(appdata, home) {
        let path = dir.join(name);
        let Ok(meta) = std::fs::metadata(&path) else { continue };
        if meta.is_file() && !found.iter().any(|other| same_file(&other.path, &path)) {
            found.push(Found { path, label, modified: meta.modified().unwrap_or(UNIX_EPOCH) });
        }
    }
    found.sort_by_key(|other| std::cmp::Reverse(other.modified));
    found
}

/// The game folders of the player's other Minecraft installs that are there, with where
/// they're from, the Minecraft Launcher's own first.
pub fn game_dirs(appdata: &Path, home: &Path) -> Vec<(PathBuf, String)> {
    let mut found: Vec<(PathBuf, String)> = Vec::new();
    let mut add = |dir: PathBuf, label: String| {
        if dir.is_dir() && !found.iter().any(|(other, _)| same_file(other, &dir)) {
            found.push((dir, label));
        }
    };

    let minecraft = appdata.join(".minecraft");
    add(minecraft.clone(), "Minecraft Launcher".to_string());
    for (name, dir) in launcher_profiles(&minecraft) {
        add(dir, format!("Minecraft Launcher · {name}"));
    }
    for app in ["ModrinthApp", "com.modrinth.theseus"] {
        for (name, dir) in folders(&appdata.join(app).join("profiles")) {
            add(dir, format!("Modrinth App · {name}"));
        }
    }
    for (name, dir) in folders(&appdata.join("PrismLauncher").join("instances")) {
        add(dir.join(".minecraft"), format!("Prism Launcher · {name}"));
        add(dir.join("minecraft"), format!("Prism Launcher · {name}"));
    }
    for (name, dir) in folders(&home.join("curseforge").join("minecraft").join("Instances")) {
        add(dir, format!("CurseForge · {name}"));
    }
    for (name, dir) in folders(&home.join(".lunarclient").join("profiles")) {
        add(dir, format!("Lunar Client · {name}"));
    }
    found
}

pub(crate) fn same_file(a: &Path, b: &Path) -> bool {
    a == b || matches!((std::fs::canonicalize(a), std::fs::canonicalize(b)), (Ok(x), Ok(y)) if x == y)
}

/// The folders directly inside `root`, with their names.
fn folders(root: &Path) -> Vec<(String, PathBuf)> {
    let Ok(entries) = std::fs::read_dir(root) else { return Vec::new() };
    entries
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| (entry.file_name().to_string_lossy().into_owned(), entry.path()))
        .collect()
}

/// The Minecraft Launcher's profiles that have a game folder of their own.
fn launcher_profiles(minecraft: &Path) -> Vec<(String, PathBuf)> {
    let Some(json) = std::fs::read(minecraft.join("launcher_profiles.json")).ok().and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
    else {
        return Vec::new();
    };
    let Some(profiles) = json.get("profiles").and_then(|profiles| profiles.as_object()) else { return Vec::new() };
    profiles
        .values()
        .filter_map(|profile| {
            let dir = profile.get("gameDir")?.as_str()?.trim();
            let name = [profile.get("name"), profile.get("lastVersionId")]
                .into_iter()
                .flatten()
                .filter_map(|value| value.as_str())
                .find(|name| !name.trim().is_empty())
                .unwrap_or("profile");
            (!dir.is_empty()).then(|| (name.to_string(), PathBuf::from(dir)))
        })
        .collect()
}

/// What `prepare` did.
#[derive(Debug, PartialEq)]
pub enum Prepared {
    /// The player has used this game folder before: nothing to change.
    Unchanged,
    /// The welcome screen is marked as done; everything else is Minecraft's default.
    SkippedWelcome,
    /// No other install, so the pack's default settings were used.
    PackDefaults,
    /// The player's settings came over from another install (its label), with the pack's
    /// defaults for anything their file doesn't have.
    Imported(String),
}

/// A real options.txt always says which Minecraft wrote it.
fn read_options(path: &Path) -> Option<Options> {
    let parsed = Options::parse(&std::fs::read_to_string(path).ok()?);
    parsed.get("version")?;
    Some(parsed)
}

/// Makes Minecraft open on its title screen. While the game folder is unused (no options.txt
/// yet, or one still waiting on the welcome screen), it first takes the newest of the player's
/// other settings files and fills in what that lacks from the pack's defaults (or takes the
/// pack's defaults alone), and keeps the file it replaces in the launcher's state folder.
pub fn prepare(paths: &Paths, others: &[Found]) -> std::io::Result<Prepared> {
    let file = paths.instance().join("options.txt");
    let existing = std::fs::read_to_string(&file).ok();
    let mut options = existing.as_deref().map(Options::parse).unwrap_or_default();
    if options.get(WELCOME_KEY) == Some("false") {
        return Ok(Prepared::Unchanged);
    }

    let defaults = read_options(&paths.instance().join(PACK_DEFAULTS));
    // Minecraft brings an older file up to date by itself, so the player's own version stays.
    let theirs = others.iter().find_map(|other| Some((read_options(&other.path)?, other.label.clone())));
    let result = match (theirs, defaults) {
        (Some((mut parsed, label)), defaults) => {
            for (key, value) in defaults.iter().flat_map(|d| d.lines.iter()) {
                if parsed.get(key).is_none() || PACK_DECIDES.contains(&key.as_str()) {
                    parsed.set(key, value);
                }
            }
            options = parsed;
            Prepared::Imported(label)
        }
        (None, Some(defaults)) => {
            options = defaults;
            Prepared::PackDefaults
        }
        (None, None) => Prepared::SkippedWelcome,
    };
    if result != Prepared::SkippedWelcome {
        if let Some(text) = &existing {
            write_atomic(&paths.state().join("options-before-import.txt"), text.as_bytes())?;
        }
        for key in NOT_COPIED {
            options.remove(key);
        }
    }
    options.set(WELCOME_KEY, "false");
    write_atomic(&file, options.to_text().as_bytes())?;
    Ok(result)
}

/// Gives the player the pack's keys they don't have yet, once each. A mod that a pack update
/// brings often has no key of its own, so Minecraft writes its key unbound (Cube Utility's
/// freelook did); the pack's binding goes there. A key the player set themselves stays theirs.
/// A pack key waits while it would share a button with another of the player's keys that the
/// pack keeps on a different one (vanilla's Pick Block on the middle mouse, say). Returns the
/// keys it bound.
pub fn give_pack_keys(paths: &Paths) -> std::io::Result<Vec<String>> {
    let file = paths.instance().join("options.txt");
    let (Some(defaults), Some(mut options)) = (read_options(&paths.instance().join(PACK_DEFAULTS)), read_options(&file)) else {
        return Ok(Vec::new());
    };
    let record = paths.state().join(KEYS_GIVEN);
    let mut given = read_record(&record);
    let before = given.len();
    let mut bound = Vec::new();
    for (key, input) in defaults.lines.iter().filter(|(key, input)| key.starts_with("key_") && input != UNBOUND) {
        if given.contains(key) {
            continue;
        }
        if options.get(key).is_some_and(|theirs| theirs != UNBOUND) {
            given.insert(key.clone());
            continue;
        }
        let clash = options
            .lines
            .iter()
            .any(|(other, theirs)| other != key && other.starts_with("key_") && theirs == input && defaults.get(other) != Some(input.as_str()));
        if clash {
            continue;
        }
        options.set(key, input);
        bound.push(key.clone());
        given.insert(key.clone());
    }
    if !bound.is_empty() {
        write_atomic(&file, options.to_text().as_bytes())?;
    }
    if given.len() != before {
        write_record(&record, &given)?;
    }
    Ok(bound)
}

/// Sets each setting the pack decides once, for players whose settings came over before the
/// pack decided it: they still have their other game's choice, usually Minecraft's default. A
/// player who changes one afterwards keeps their choice. Returns the settings it changed.
pub fn give_pack_settings(paths: &Paths) -> std::io::Result<Vec<String>> {
    let file = paths.instance().join("options.txt");
    let (Some(defaults), Some(mut options)) = (read_options(&paths.instance().join(PACK_DEFAULTS)), read_options(&file)) else {
        return Ok(Vec::new());
    };
    let record = paths.state().join(SETTINGS_GIVEN);
    let mut given = read_record(&record);
    let before = given.len();
    let mut changed = Vec::new();
    for key in PACK_DECIDES {
        let Some(value) = defaults.get(key) else { continue };
        if !given.insert(key.to_string()) {
            continue;
        }
        if options.get(key) != Some(value) {
            options.set(key, value);
            changed.push(key.to_string());
        }
    }
    if !changed.is_empty() {
        write_atomic(&file, options.to_text().as_bytes())?;
    }
    if given.len() != before {
        write_record(&record, &given)?;
    }
    Ok(changed)
}

/// A record of what the pack has handed out: one setting name per line.
pub(crate) fn read_record(path: &Path) -> BTreeSet<String> {
    std::fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .filter(|key| !key.is_empty())
        .map(str::to_string)
        .collect()
}

pub(crate) fn write_record(path: &Path, given: &BTreeSet<String>) -> std::io::Result<()> {
    let text: String = given.iter().map(|key| format!("{key}\n")).collect();
    write_atomic(path, text.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// A fresh folder under the system temp folder, removed again when dropped.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("cuc-options-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn found(path: PathBuf, label: &str) -> Found {
        Found { path, label: label.to_string(), modified: UNIX_EPOCH }
    }

    const THEIRS: &str = "version:5023\nlang:de_de\nkey_key.jump:key.keyboard.space\nlastServer:play.cubecraft.net:25565\nresourcePacks:[\"vanilla\",\"file/ocd.zip\"]\nincompatibleResourcePacks:[]\nonboardAccessibility:false\n";

    #[test]
    fn keeps_every_line_and_colons_in_values() {
        let options = Options::parse(THEIRS);
        assert_eq!(options.to_text(), THEIRS);
        assert_eq!(options.get("lastServer"), Some("play.cubecraft.net:25565"));
        assert_eq!(Options::parse("a:1\r\nb:2\r\n").to_text(), "a:1\nb:2\n");
    }

    #[test]
    fn set_replaces_in_place_or_adds_at_the_end() {
        let mut options = Options::parse("a:1\nb:2\n");
        options.set("a", "3");
        options.set("c", "4");
        options.remove("b");
        assert_eq!(options.to_text(), "a:3\nc:4\n");
    }

    #[test]
    fn first_launch_takes_the_players_settings() {
        let dir = TempDir::new("import");
        let paths = Paths::new(dir.0.join("data"));
        let theirs = dir.0.join("minecraft").join("options.txt");
        write(&theirs, THEIRS);
        let not_options = dir.0.join("empty").join("options.txt");
        write(&not_options, "hello\n");

        let result = prepare(&paths, &[found(not_options, "Mod config"), found(theirs, "Minecraft Launcher")]).unwrap();
        assert_eq!(result, Prepared::Imported("Minecraft Launcher".to_string()));
        let ours = Options::parse(&std::fs::read_to_string(paths.instance().join("options.txt")).unwrap());
        assert_eq!(ours.get("lang"), Some("de_de"));
        assert_eq!(ours.get("key_key.jump"), Some("key.keyboard.space"));
        assert_eq!(ours.get("version"), Some("5023"));
        assert_eq!(ours.get(WELCOME_KEY), Some("false"));
        assert_eq!(ours.get("resourcePacks"), None);
        assert!(!paths.state().join("options-before-import.txt").exists());

        // From then on the player's own changes stay.
        assert_eq!(prepare(&paths, &[found(dir.0.join("minecraft").join("options.txt"), "Minecraft Launcher")]).unwrap(), Prepared::Unchanged);
    }

    #[test]
    fn a_folder_still_on_the_welcome_screen_counts_as_unused() {
        let dir = TempDir::new("welcome");
        let paths = Paths::new(dir.0.join("data"));
        let untouched = "version:5023\nlang:en_us\nonboardAccessibility:true\n";
        write(&paths.instance().join("options.txt"), untouched);
        let theirs = dir.0.join("minecraft").join("options.txt");
        write(&theirs, THEIRS);

        assert_eq!(prepare(&paths, &[found(theirs, "Minecraft Launcher")]).unwrap(), Prepared::Imported("Minecraft Launcher".to_string()));
        assert_eq!(std::fs::read_to_string(paths.state().join("options-before-import.txt")).unwrap(), untouched);
    }

    #[test]
    fn without_other_installs_only_the_welcome_screen_goes() {
        let dir = TempDir::new("defaults");
        let paths = Paths::new(dir.0.join("data"));
        assert_eq!(prepare(&paths, &[]).unwrap(), Prepared::SkippedWelcome);
        assert_eq!(std::fs::read_to_string(paths.instance().join("options.txt")).unwrap(), "onboardAccessibility:false\n");

        write(&paths.instance().join("options.txt"), "version:5023\nfov:0.5\nonboardAccessibility:true\n");
        assert_eq!(prepare(&paths, &[]).unwrap(), Prepared::SkippedWelcome);
        assert_eq!(std::fs::read_to_string(paths.instance().join("options.txt")).unwrap(), "version:5023\nfov:0.5\nonboardAccessibility:false\n");
    }

    const DEFAULTS: &str = "version:5023\nlang:en_us\nguiScale:3\nkey_key.cubeutility.zoom:key.keyboard.grave.accent\nonboardAccessibility:false\n";

    #[test]
    fn the_packs_defaults_fill_in_what_the_players_file_lacks() {
        let dir = TempDir::new("defaults-merge");
        let paths = Paths::new(dir.0.join("data"));
        write(&paths.instance().join(PACK_DEFAULTS), DEFAULTS);
        let theirs = dir.0.join("minecraft").join("options.txt");
        write(&theirs, THEIRS);

        assert_eq!(prepare(&paths, &[found(theirs, "Minecraft Launcher")]).unwrap(), Prepared::Imported("Minecraft Launcher".to_string()));
        let ours = Options::parse(&std::fs::read_to_string(paths.instance().join("options.txt")).unwrap());
        assert_eq!(ours.get("lang"), Some("de_de"), "the player's own settings win");
        assert_eq!(ours.get("guiScale"), Some("3"), "the pack fills in what they never set");
        assert_eq!(ours.get("key_key.cubeutility.zoom"), Some("key.keyboard.grave.accent"));
        assert_eq!(ours.get("resourcePacks"), None);
    }

    #[test]
    fn without_other_installs_the_packs_defaults_are_used() {
        let dir = TempDir::new("defaults-only");
        let paths = Paths::new(dir.0.join("data"));
        write(&paths.instance().join(PACK_DEFAULTS), DEFAULTS);
        assert_eq!(prepare(&paths, &[]).unwrap(), Prepared::PackDefaults);
        assert_eq!(std::fs::read_to_string(paths.instance().join("options.txt")).unwrap(), DEFAULTS);
        // Played since: left alone, even when the pack's defaults change.
        write(&paths.instance().join(PACK_DEFAULTS), "version:5023\nguiScale:2\n");
        assert_eq!(prepare(&paths, &[]).unwrap(), Prepared::Unchanged);
    }

    #[test]
    fn a_played_folder_is_left_alone() {
        let dir = TempDir::new("played");
        let paths = Paths::new(dir.0.join("data"));
        let played = "version:5023\nfov:0.75\nonboardAccessibility:false\n";
        write(&paths.instance().join("options.txt"), played);
        let theirs = dir.0.join("minecraft").join("options.txt");
        write(&theirs, THEIRS);
        assert_eq!(prepare(&paths, &[found(theirs, "Minecraft Launcher")]).unwrap(), Prepared::Unchanged);
        assert_eq!(std::fs::read_to_string(paths.instance().join("options.txt")).unwrap(), played);
    }

    const PACK_KEYS: &str = "version:5023\nkey_key.pickItem:key.keyboard.p\nkey_key.spectatorHotbar:key.mouse.middle\nkey_key.cubeutility.freelook:key.mouse.middle\nkey_key.cubeutility.zoom:key.keyboard.c\nkey_key.cubeutility.vote:key.keyboard.unknown\n";

    fn played(paths: &Paths, options: &str) {
        write(&paths.instance().join(PACK_DEFAULTS), PACK_KEYS);
        write(&paths.instance().join("options.txt"), options);
    }

    fn key(paths: &Paths, name: &str) -> Option<String> {
        Options::parse(&std::fs::read_to_string(paths.instance().join("options.txt")).unwrap()).get(name).map(str::to_string)
    }

    #[test]
    fn a_key_a_pack_update_brought_unbound_gets_the_packs_binding_once() {
        let dir = TempDir::new("keys-once");
        let paths = Paths::new(dir.0.join("data"));
        // Like the player whose freelook stayed unbound: the middle mouse is the spectator
        // hotbar's too, as in the pack, so sharing it is fine.
        played(&paths, "version:5023\nkey_key.spectatorHotbar:key.mouse.middle\nkey_key.cubeutility.freelook:key.keyboard.unknown\nkey_key.cubeutility.zoom:key.keyboard.grave.accent\nonboardAccessibility:false\n");

        let bound = give_pack_keys(&paths).unwrap();
        assert_eq!(bound, ["key_key.pickItem", "key_key.cubeutility.freelook"]);
        assert_eq!(key(&paths, "key_key.cubeutility.freelook").as_deref(), Some("key.mouse.middle"));
        assert_eq!(key(&paths, "key_key.cubeutility.zoom").as_deref(), Some("key.keyboard.grave.accent"), "their own key stays");
        assert_eq!(key(&paths, "key_key.cubeutility.vote"), None, "keys the pack leaves unbound aren't given");

        // Unbinding it again is their choice now.
        write(&paths.instance().join("options.txt"), "version:5023\nkey_key.cubeutility.freelook:key.keyboard.unknown\n");
        assert!(give_pack_keys(&paths).unwrap().is_empty());
        assert_eq!(key(&paths, "key_key.cubeutility.freelook").as_deref(), Some(UNBOUND));
    }

    #[test]
    fn a_pack_key_waits_while_it_would_share_a_button_the_pack_keeps_apart() {
        let dir = TempDir::new("keys-clash");
        let paths = Paths::new(dir.0.join("data"));
        // Vanilla's Pick Block is on the middle mouse; the pack keeps it on P.
        played(&paths, "version:5023\nkey_key.pickItem:key.mouse.middle\nkey_key.spectatorHotbar:key.mouse.middle\nkey_key.cubeutility.freelook:key.keyboard.unknown\n");
        assert!(!give_pack_keys(&paths).unwrap().contains(&"key_key.cubeutility.freelook".to_string()));
        assert_eq!(key(&paths, "key_key.cubeutility.freelook").as_deref(), Some(UNBOUND));

        // Once they move Pick Block, freelook gets the middle mouse.
        write(&paths.instance().join("options.txt"), "version:5023\nkey_key.pickItem:key.keyboard.f\nkey_key.spectatorHotbar:key.mouse.middle\nkey_key.cubeutility.freelook:key.keyboard.unknown\n");
        assert_eq!(give_pack_keys(&paths).unwrap(), ["key_key.cubeutility.freelook"]);
        assert_eq!(key(&paths, "key_key.cubeutility.freelook").as_deref(), Some("key.mouse.middle"));
    }

    const IDLE_DEFAULTS: &str = "version:5023\ninactivityFpsLimit:\"minimized\"\nfov:1.0\n";

    #[test]
    fn the_pack_decides_the_inactivity_limit_even_when_settings_come_over() {
        let dir = TempDir::new("pack-decides");
        let paths = Paths::new(dir.0.join("data"));
        write(&paths.instance().join(PACK_DEFAULTS), IDLE_DEFAULTS);
        let theirs = dir.0.join("minecraft").join("options.txt");
        write(&theirs, "version:5023\ninactivityFpsLimit:\"afk\"\nfov:0.5\n");

        assert_eq!(prepare(&paths, &[found(theirs, "Minecraft Launcher")]).unwrap(), Prepared::Imported("Minecraft Launcher".to_string()));
        assert_eq!(key(&paths, "inactivityFpsLimit").as_deref(), Some("\"minimized\""));
        assert_eq!(key(&paths, "fov").as_deref(), Some("0.5"), "their other settings still win");
        assert!(give_pack_settings(&paths).unwrap().is_empty(), "nothing left to set afterwards");
    }

    #[test]
    fn settings_that_came_over_earlier_get_the_packs_inactivity_limit_once() {
        let dir = TempDir::new("settings-once");
        let paths = Paths::new(dir.0.join("data"));
        write(&paths.instance().join(PACK_DEFAULTS), IDLE_DEFAULTS);
        write(&paths.instance().join("options.txt"), "version:5023\ninactivityFpsLimit:\"afk\"\nfov:0.5\nonboardAccessibility:false\n");

        assert_eq!(give_pack_settings(&paths).unwrap(), ["inactivityFpsLimit"]);
        assert_eq!(key(&paths, "inactivityFpsLimit").as_deref(), Some("\"minimized\""));
        assert_eq!(key(&paths, "fov").as_deref(), Some("0.5"));

        // Picking AFK again in Video Settings is their choice now.
        write(&paths.instance().join("options.txt"), "version:5023\ninactivityFpsLimit:\"afk\"\n");
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        assert_eq!(key(&paths, "inactivityFpsLimit").as_deref(), Some("\"afk\""));
    }

    #[test]
    fn without_the_packs_defaults_or_a_played_game_nothing_changes() {
        let dir = TempDir::new("keys-none");
        let paths = Paths::new(dir.0.join("data"));
        assert!(give_pack_keys(&paths).unwrap().is_empty());
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        write(&paths.instance().join("options.txt"), "version:5023\n");
        assert!(give_pack_keys(&paths).unwrap().is_empty());
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        assert!(!paths.state().join(KEYS_GIVEN).exists());
        assert!(!paths.state().join(SETTINGS_GIVEN).exists());
    }

    #[test]
    fn finds_game_folders_of_known_launchers_newest_first() {
        let dir = TempDir::new("find");
        let (appdata, home) = (dir.0.join("Roaming"), dir.0.join("home"));
        let old = SystemTime::now() - Duration::from_secs(3600);
        let place = |path: PathBuf, modified: SystemTime| {
            write(&path, "version:5023\n");
            std::fs::File::options().write(true).open(&path).unwrap().set_modified(modified).unwrap();
        };
        place(appdata.join(".minecraft").join("options.txt"), old);
        place(appdata.join("ModrinthApp").join("profiles").join("CubeCraft").join("options.txt"), SystemTime::now());
        place(appdata.join("PrismLauncher").join("instances").join("Skyblock").join(".minecraft").join("options.txt"), old - Duration::from_secs(60));
        place(home.join(".lunarclient").join("profiles").join("1.21").join("options.txt"), old - Duration::from_secs(120));
        // A mod's own config file with the same name isn't a game folder.
        place(appdata.join("ModrinthApp").join("profiles").join("CubeCraft").join("config").join("fancymenu").join("options.txt"), SystemTime::now());
        // A Minecraft Launcher profile with its own game folder, and one that uses the default.
        let profile_dir = dir.0.join("games").join("26.3");
        place(profile_dir.join("options.txt"), old - Duration::from_secs(30));
        let profiles = serde_json::json!({ "profiles": {
            "a": { "name": "Fabric 26.3", "gameDir": profile_dir.to_string_lossy() },
            "b": { "name": "", "lastVersionId": "latest-release" }
        }});
        write(&appdata.join(".minecraft").join("launcher_profiles.json"), &profiles.to_string());

        let labels: Vec<String> = find_others(&appdata, &home).into_iter().map(|f| f.label).collect();
        assert_eq!(labels, ["Modrinth App · CubeCraft", "Minecraft Launcher", "Minecraft Launcher · Fabric 26.3", "Prism Launcher · Skyblock", "Lunar Client · 1.21"]);
    }
}
