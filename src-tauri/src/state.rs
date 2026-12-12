use crate::{library, platform};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, io::ErrorKind, path::Path};

#[derive(Deserialize, Serialize, Default)]
struct Profile {
    id: String,
    name: String,
    emoji: Option<String>,
    #[serde(skip_deserializing)]
    is_builtin: bool,
    #[serde(default)]
    enabled_mod_ids: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Registry {
    active_profile_id: String,
    profiles: Vec<Profile>,
    profile_order: Vec<String>,
    vanilla_emoji: Option<String>,
}

fn read(path: &Path) -> Result<Option<Value>, String> {
    let text = match fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    let data: Value =
        serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    if !data.is_object() || data.get("schema_version").is_some_and(|v| v != 1) {
        return Err(format!("Unsupported data format in {}", path.display()));
    }
    Ok(Some(data))
}

pub fn load(home: &Path, status_only: bool, selected: Option<String>) -> Result<Value, String> {
    let dir = platform::data_dir(home);
    let mut settings = json!({"schema_version":1,"game_dir_override":null,"include_smapi_builtins":true,"theme":"system",
        "color_scheme":"rosepine","language":"en","show_in_menu_bar":false,"dismissed_first_run_import":false});
    if let Some(saved) = read(&dir.join("settings.json"))? {
        for (key, value) in settings.as_object_mut().unwrap() {
            if let Some(v) = saved.get(key) {
                *value = v.clone()
            }
        }
    }
    let status = platform::status(home, settings["game_dir_override"].as_str());
    if status_only {
        return Ok(status);
    }
    let mut registry: Registry = match read(&dir.join("profiles.json"))? {
        Some(saved) => serde_json::from_value(saved).map_err(|e| e.to_string())?,
        None => Registry {
            profiles: vec![Profile {
                id: "modded".into(),
                name: "Modded".into(),
                ..Default::default()
            }],
            ..Default::default()
        },
    };
    let profiles = &mut registry.profiles;
    profiles.retain(|p| p.id != "vanilla");
    let requested = selected.unwrap_or(registry.active_profile_id);
    let active = if requested == "vanilla" || profiles.iter().any(|p| p.id == requested) {
        requested
    } else {
        profiles
            .first()
            .map(|p| p.id.clone())
            .unwrap_or_else(|| "vanilla".into())
    };
    profiles.insert(
        0,
        Profile {
            id: "vanilla".into(),
            name: "Vanilla".into(),
            is_builtin: true,
            emoji: registry.vanilla_emoji,
            ..Default::default()
        },
    );
    profiles.sort_by_key(|p| {
        registry
            .profile_order
            .iter()
            .position(|id| id == &p.id)
            .unwrap_or(usize::MAX)
    });
    let mods = library::scan(&dir.join("library"));
    let enabled = &profiles
        .iter()
        .find(|p| p.id == active)
        .unwrap()
        .enabled_mod_ids;
    let missing = library::missing(
        &mods,
        enabled,
        settings["include_smapi_builtins"].as_bool().unwrap_or(true),
    );
    Ok(
        json!({"status":status,"settings":settings,"profiles":profiles,"active_profile_id":active,
        "mods":mods,"missing_dependencies":missing,"game_state":{"running":false,"profile_id":null,"pid":null},
        "existing_default_mods_count":0}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_run_is_read_only() {
        let home = tempfile::tempdir().unwrap();
        let state = load(home.path(), false, None).unwrap();
        assert_eq!(state["profiles"][0]["id"], "vanilla");
        assert_eq!(state["active_profile_id"], "modded");
        assert_eq!(state["settings"]["theme"], "system");
        assert!(!platform::data_dir(home.path()).exists());
    }

    #[test]
    fn reads_v1_registry_and_resolves_content_pack_dependencies() {
        let home = tempfile::tempdir().unwrap();
        let data = platform::data_dir(home.path());
        let nested = data.join("library/Farm/nested");
        let provider = data.join("library/Loader");
        fs::create_dir_all(&nested).unwrap();
        fs::create_dir_all(&provider).unwrap();
        fs::write(nested.join("Manifest.json"),"\u{feff}{ // SMAPI\n Name:'Farm', UniqueID:'Test.Farm', ContentPackFor:{UniqueID:'Test.Load'}, Dependencies:[{UniqueID:'extra', IsRequired:false}],}").unwrap();
        fs::write(
            provider.join("manifest.json"),
            "{Name:'Loader',UniqueID:'test.load'}",
        )
        .unwrap();
        let saved = r#"{"schema_version":1,"active_profile_id":"old","profiles":[{"id":"farm","name":"농장","enabled_mod_ids":["Farm"]}],"profile_order":["farm","vanilla"],"vanilla_emoji":"🌱"}"#;
        fs::write(data.join("profiles.json"), saved).unwrap();
        let state = load(home.path(), false, None).unwrap();
        assert_eq!(state["active_profile_id"], "farm");
        assert_eq!(state["profiles"][1]["emoji"], "🌱");
        assert_eq!(state["missing_dependencies"].as_array().unwrap().len(), 1);
        assert_eq!(
            state["missing_dependencies"][0]["available_mod_id"],
            "Loader"
        );
        let vanilla = load(home.path(), false, Some("vanilla".into())).unwrap();
        assert_eq!(vanilla["missing_dependencies"], json!([]));
        assert_eq!(
            fs::read_to_string(data.join("profiles.json")).unwrap(),
            saved
        );
    }

    #[test]
    fn detects_override_and_preserves_original_binary() {
        let home = tempfile::tempdir().unwrap();
        let data = platform::data_dir(home.path());
        let game = home.path().join("Game.app/Contents/MacOS");
        fs::create_dir_all(&data).unwrap();
        fs::create_dir_all(&game).unwrap();
        for binary in [
            "StardewModdingAPI",
            "StardewValley-original",
            "StardewValley",
        ] {
            fs::write(game.join(binary), "").unwrap()
        }
        fs::write(
            data.join("settings.json"),
            json!({"game_dir_override":home.path().join("Game.app")}).to_string(),
        )
        .unwrap();
        let status = load(home.path(), true, None).unwrap();
        assert_eq!(status["game_source"], "custom");
        assert_eq!(status["smapi_installed"], true);
        assert_eq!(
            status["vanilla_executable"],
            json!(game.join("StardewValley-original"))
        );
        fs::write(data.join("settings.json"), r#"{"schema_version":2}"#).unwrap();
        assert!(load(home.path(), false, None).is_err());
    }
}
