//! Settings in mods' own config files that the pack decides. The pack writes a mod's config
//! file only for players who don't have it yet ("if-missing" in pack.toml), so a player who
//! already had the file would never get a setting the pack decides later. Each one here is set
//! in their file once (recorded in the launcher's state folder); a player who changes it
//! afterwards keeps their choice.

use std::collections::BTreeMap;

use serde_json::{Map, Value};

use super::options::{read_record, write_record};
use crate::paths::Paths;
use crate::sync::write_atomic;

/// What the pack does to a setting.
enum Change {
    /// Gives it this value (JSON).
    Set(&'static str),
    /// Puts this value (JSON) in the list there, unless the list has it already. The rest of the
    /// list stays the player's.
    Add(&'static str),
}

use Change::{Add, Set};

/// A config file in the game folder, the setting's place in its JSON (keys joined by `/`) and
/// what the pack does to it.
const PACK_DECIDES: &[(&str, &str, Change)] = &[
    // Dynamic FPS never lowers the frame rate. Its Idle state (10 FPS after five minutes
    // without input) is off, and it keeps full speed under the mouse (60 FPS on its defaults)
    // and behind other windows (1 FPS), as the pack's copy of the file has it.
    ("config/dynamic_fps.json", "idle/timeout", Set("0")),
    ("config/dynamic_fps.json", "states/hovered/frame_rate_target", Set("-1")),
    ("config/dynamic_fps.json", "states/unfocused/frame_rate_target", Set("-1")),
    // Packet Logger, a tool for looking at what servers send, is off until someone switches it on
    // (F7). On, it writes every packet to a log file and formats each one first: on the way in
    // on the network thread, and on the way out on the game thread, before a hit or a click
    // leaves for the server.
    ("config/packetlogger.json", "enabled", Set("false")),
    // EntityCulling doesn't draw what's hidden behind blocks, but on its defaults it looks where
    // things are only every fifth tick, so a player stepping out from behind a wall, or an arrow
    // coming over one, could stay undrawn for a quarter of a second. It looks every tick now, and
    // never hides players and what they shoot or throw.
    ("config/entityculling.json", "captureRate", Set("1")),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:player""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:arrow""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:spectral_arrow""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:trident""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:snowball""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:egg""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:ender_pearl""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:fishing_bobber""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:fireball""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:small_fireball""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:wind_charge""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:splash_potion""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:lingering_potion""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:experience_bottle""#)),
    ("config/entityculling.json", "entityWhitelist", Add(r#""minecraft:tnt""#)),
];

/// The settings this player has been given, one `file setting` per line, with the value after
/// them for a list.
const GIVEN: &str = "pack-mod-settings-given.txt";

/// Sets each setting the pack decides in a mod's config file, once. A file that isn't there yet
/// waits: the pack's own copy, which has the setting, comes with the next sync. So does a file
/// that isn't a JSON object. Returns the settings it changed.
pub fn give_pack_settings(paths: &Paths) -> std::io::Result<Vec<String>> {
    let record = paths.state().join(GIVEN);
    let mut given = read_record(&record);
    let before = given.len();
    let mut changed = Vec::new();
    // Each file's JSON, read once, and whether it changed.
    let mut files: BTreeMap<&str, Option<(Value, bool)>> = BTreeMap::new();
    for (file, setting, change) in PACK_DECIDES {
        let name = match change {
            Set(_) => format!("{file} {setting}"),
            Add(value) => format!("{file} {setting} {value}"),
        };
        if given.contains(&name) {
            continue;
        }
        let entry = files.entry(*file).or_insert_with(|| {
            std::fs::read_to_string(paths.instance().join(file))
                .ok()
                .and_then(|text| serde_json::from_str::<Value>(&text).ok())
                .filter(Value::is_object)
                .map(|json| (json, false))
        });
        let Some((json, dirty)) = entry else { continue };
        let done = match change {
            Set(value) => set(json, setting, serde_json::from_str(value).expect("the pack's values are JSON")),
            Add(value) => add(json, setting, serde_json::from_str(value).expect("the pack's values are JSON")),
        };
        if done {
            *dirty = true;
            changed.push(name.clone());
        }
        given.insert(name);
    }
    for (file, entry) in files {
        if let Some((json, true)) = entry {
            let text = serde_json::to_string_pretty(&json).map_err(std::io::Error::other)?;
            write_atomic(&paths.instance().join(file), text.as_bytes())?;
        }
    }
    if given.len() != before {
        write_record(&record, &given)?;
    }
    Ok(changed)
}

/// Puts `value` at `setting` (keys joined by `/`), making the objects on the way. False when it
/// already had that value, or something that isn't an object is in the way.
fn set(json: &mut Value, setting: &str, value: Value) -> bool {
    let (parents, key) = setting.rsplit_once('/').map_or(("", setting), |(parents, key)| (parents, key));
    let mut here = json;
    for parent in parents.split('/').filter(|parent| !parent.is_empty()) {
        let Some(object) = here.as_object_mut() else { return false };
        here = object.entry(parent).or_insert_with(|| Value::Object(Map::new()));
    }
    let Some(object) = here.as_object_mut() else { return false };
    if object.get(key) == Some(&value) {
        return false;
    }
    object.insert(key.to_string(), value);
    true
}

/// Puts `value` in the list at `setting` (keys joined by `/`), making the list and the objects on
/// the way. False when the list already has it, or something that isn't a list is in the way.
fn add(json: &mut Value, setting: &str, value: Value) -> bool {
    let (parents, key) = setting.rsplit_once('/').map_or(("", setting), |(parents, key)| (parents, key));
    let mut here = json;
    for parent in parents.split('/').filter(|parent| !parent.is_empty()) {
        let Some(object) = here.as_object_mut() else { return false };
        here = object.entry(parent).or_insert_with(|| Value::Object(Map::new()));
    }
    let Some(object) = here.as_object_mut() else { return false };
    let Some(list) = object.entry(key).or_insert_with(|| Value::Array(Vec::new())).as_array_mut() else { return false };
    if list.contains(&value) {
        return false;
    }
    list.push(value);
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// A fresh folder under the system temp folder, removed again when dropped.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("cuc-mod-configs-{name}-{}", std::process::id()));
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

    const DYNAMIC_FPS: &str = "config/dynamic_fps.json";

    fn write_config(paths: &Paths, text: &str) {
        let path = paths.instance().join(DYNAMIC_FPS);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn read_config(paths: &Paths) -> Value {
        serde_json::from_str(&std::fs::read_to_string(paths.instance().join(DYNAMIC_FPS)).unwrap()).unwrap()
    }

    #[test]
    fn dynamic_fps_on_its_defaults_stops_lowering_the_frame_rate_once() {
        let dir = TempDir::new("defaults");
        let paths = Paths::new(dir.0.join("data"));
        // What Dynamic FPS writes when it starts without a file: everything on its defaults.
        write_config(&paths, "{}");

        let changed = give_pack_settings(&paths).unwrap();
        assert_eq!(changed.len(), 3);
        let json = read_config(&paths);
        assert_eq!(json.pointer("/idle/timeout"), Some(&Value::from(0)));
        assert_eq!(json.pointer("/states/hovered/frame_rate_target"), Some(&Value::from(-1)));
        assert_eq!(json.pointer("/states/unfocused/frame_rate_target"), Some(&Value::from(-1)));

        // Switching idling back on in Background frame rate is their choice now.
        write_config(&paths, r#"{"idle":{"timeout":600}}"#);
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        assert_eq!(read_config(&paths).pointer("/idle/timeout"), Some(&Value::from(600)));
    }

    #[test]
    fn the_rest_of_the_players_file_stays() {
        let dir = TempDir::new("keeps");
        let paths = Paths::new(dir.0.join("data"));
        // The pack's older copy, plus a change of their own.
        write_config(&paths, r#"{"states":{"hovered":{"frame_rate_target":-1},"unfocused":{"frame_rate_target":-1,"volume_multipliers":{"master":0.5}}}}"#);

        assert_eq!(give_pack_settings(&paths).unwrap(), ["config/dynamic_fps.json idle/timeout"]);
        let json = read_config(&paths);
        assert_eq!(json.pointer("/idle/timeout"), Some(&Value::from(0)));
        assert_eq!(json.pointer("/states/unfocused/volume_multipliers/master"), Some(&Value::from(0.5)));
    }

    #[test]
    fn a_missing_or_broken_file_waits() {
        let dir = TempDir::new("missing");
        let paths = Paths::new(dir.0.join("data"));
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        write_config(&paths, "not json");
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        assert_eq!(std::fs::read_to_string(paths.instance().join(DYNAMIC_FPS)).unwrap(), "not json");
        assert!(!paths.state().join(GIVEN).exists());

        // The pack's own copy arrives with everything already set: nothing to change.
        write_config(&paths, &std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../pack/configs/config/dynamic_fps.json")).unwrap());
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        assert!(paths.state().join(GIVEN).exists());
    }

    fn write_file(paths: &Paths, file: &str, text: &str) {
        let path = paths.instance().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn read_file(paths: &Paths, file: &str) -> Value {
        serde_json::from_str(&std::fs::read_to_string(paths.instance().join(file)).unwrap()).unwrap()
    }

    const PACKET_LOGGER: &str = "config/packetlogger.json";
    const ENTITY_CULLING: &str = "config/entityculling.json";

    #[test]
    fn packet_logger_goes_off_once() {
        let dir = TempDir::new("packetlogger");
        let paths = Paths::new(dir.0.join("data"));
        // What Packet Logger writes on its first start: logging on, into a file.
        write_file(&paths, PACKET_LOGGER, r#"{"enabled":true,"output":"FILE","ignored":["ClientboundSetTimePacket"],"maxFileSizeMB":20}"#);

        assert_eq!(give_pack_settings(&paths).unwrap(), ["config/packetlogger.json enabled"]);
        let json = read_file(&paths, PACKET_LOGGER);
        assert_eq!(json["enabled"], Value::from(false));
        assert_eq!(json["output"], Value::from("FILE"), "the rest of their settings stay");
        assert_eq!(json["ignored"], serde_json::json!(["ClientboundSetTimePacket"]));

        // Switched back on with F7: their choice from then on.
        write_file(&paths, PACKET_LOGGER, r#"{"enabled":true}"#);
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        assert_eq!(read_file(&paths, PACKET_LOGGER)["enabled"], Value::from(true));
    }

    #[test]
    fn entity_culling_looks_every_tick_and_never_hides_players_or_what_they_shoot() {
        let dir = TempDir::new("entityculling");
        let paths = Paths::new(dir.0.join("data"));
        // EntityCulling's own defaults, with a choice of the player's.
        write_file(
            &paths,
            ENTITY_CULLING,
            r#"{"configVersion":9,"safeMode":true,"captureRate":5,"sleepDelay":10,"forceDisplayCulling":true,
                "entityWhitelist":["botania:mana_burst","quark:soul_bead"],"tickCulling":true}"#,
        );

        let changed = give_pack_settings(&paths).unwrap();
        assert!(changed.contains(&"config/entityculling.json captureRate".to_string()));
        assert!(changed.contains(&r#"config/entityculling.json entityWhitelist "minecraft:player""#.to_string()));
        let json = read_file(&paths, ENTITY_CULLING);
        assert_eq!(json["captureRate"], Value::from(1));
        assert_eq!(json["forceDisplayCulling"], Value::from(true), "their own choice stays");
        let list = json["entityWhitelist"].as_array().unwrap();
        for id in ["botania:mana_burst", "quark:soul_bead", "minecraft:player", "minecraft:arrow", "minecraft:fishing_bobber", "minecraft:tnt"] {
            assert_eq!(list.iter().filter(|v| v.as_str() == Some(id)).count(), 1, "{id} once");
        }

        // Taking players back off the list is their choice from then on.
        let mut json = json;
        json["entityWhitelist"].as_array_mut().unwrap().retain(|v| v.as_str() != Some("minecraft:player"));
        write_file(&paths, ENTITY_CULLING, &json.to_string());
        assert!(give_pack_settings(&paths).unwrap().is_empty());
        assert!(!read_file(&paths, ENTITY_CULLING)["entityWhitelist"].as_array().unwrap().contains(&Value::from("minecraft:player")));
    }

    #[test]
    fn the_packs_own_copies_need_nothing() {
        let dir = TempDir::new("packcopies");
        let paths = Paths::new(dir.0.join("data"));
        let mut files: Vec<&str> = PACK_DECIDES.iter().map(|(file, _, _)| *file).collect();
        files.dedup();
        for file in files {
            let pack_copy = format!("{}/../pack/configs/{file}", env!("CARGO_MANIFEST_DIR"));
            write_file(&paths, file, &std::fs::read_to_string(&pack_copy).unwrap_or_else(|_| panic!("the pack ships {file}")));
        }
        assert!(give_pack_settings(&paths).unwrap().is_empty(), "the pack's copies already have every setting");
    }

    #[test]
    fn add_keeps_the_players_list() {
        let mut json = serde_json::json!({ "list": ["theirs"], "number": 5 });
        assert!(add(&mut json, "list", Value::from("ours")));
        assert!(!add(&mut json, "list", Value::from("ours")), "already there");
        assert!(!add(&mut json, "number", Value::from("ours")), "a number is in the way");
        assert!(add(&mut json, "new/list", Value::from(1)));
        assert_eq!(json, serde_json::json!({ "list": ["theirs", "ours"], "number": 5, "new": { "list": [1] } }));
    }

    #[test]
    fn set_makes_the_objects_on_the_way() {
        let mut json = serde_json::json!({ "states": { "hovered": 5 } });
        assert!(set(&mut json, "idle/timeout", Value::from(0)));
        assert!(!set(&mut json, "idle/timeout", Value::from(0)), "already set");
        assert!(!set(&mut json, "states/hovered/frame_rate_target", Value::from(-1)), "a number is in the way");
        assert!(set(&mut json, "top", Value::from(true)));
        assert_eq!(json, serde_json::json!({ "idle": { "timeout": 0 }, "states": { "hovered": 5 }, "top": true }));
    }
}
