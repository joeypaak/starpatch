use crate::{library, platform};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, io::ErrorKind, path::Path};

#[derive(Clone, Deserialize, Serialize, Default)]
pub struct Profile {
    pub id: String,
    name: String,
    emoji: Option<String>,
    #[serde(skip_deserializing)]
    is_builtin: bool,
    #[serde(default)]
    pub enabled_mod_ids: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct Registry {
    pub active_profile_id: String,
    pub profiles: Vec<Profile>,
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

use anyhow::{anyhow, ensure, Result as Fallible};
use std::io::Write;

fn save(path: &Path, data: Value) -> Fallible<()> {
    let parent = path.parent().unwrap();
    fs::create_dir_all(parent)?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
    serde_json::to_writer_pretty(&mut tmp, &data)?;
    writeln!(tmp)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}

pub fn settings(dir: &Path) -> Fallible<Value> {
    let mut data = json!({
        "schema_version":1, "game_dir_override":null, "include_smapi_builtins":true,
        "theme":"system","color_scheme":"rosepine","language":"en",
        "show_in_menu_bar":false,"dismissed_first_run_import":false
    });
    if let Some(saved) = read(&dir.join("settings.json")).map_err(anyhow::Error::msg)? {
        merge(&mut data, &saved)?;
    }
    Ok(data)
}
fn merge(data: &mut Value, patch: &Value) -> Fallible<()> {
    for (key, v) in patch
        .as_object()
        .ok_or_else(|| anyhow!("Expected settings object"))?
    {
        let valid = match key.as_str() {
            "theme" => matches!(v.as_str(), Some("system" | "dark" | "light")),
            "color_scheme" => matches!(
                v.as_str(),
                Some("rosepine" | "gruvbox" | "everforest" | "nord")
            ),
            "language" => matches!(v.as_str(), Some("en" | "ko")),
            "game_dir_override" => {
                v.is_null() || v.as_str().is_some_and(|s| Path::new(s).is_absolute())
            }
            "include_smapi_builtins" | "show_in_menu_bar" | "dismissed_first_run_import" => {
                v.is_boolean()
            }
            _ => continue,
        };
        ensure!(valid, "Invalid setting: {key}");
        data[key] = v.clone();
    }
    Ok(())
}
pub fn update(dir: &Path, patch: &Value) -> Fallible<Value> {
    let mut data = settings(dir)?;
    merge(&mut data, patch)?;
    save(&dir.join("settings.json"), data.clone())?;
    Ok(data)
}

fn emoji(s: Option<&str>) -> Option<String> {
    s.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(16).collect())
}
impl Registry {
    pub fn load(dir: &Path) -> Fallible<Self> {
        let mut r: Self = match read(&dir.join("profiles.json")).map_err(anyhow::Error::msg)? {
            Some(saved) => serde_json::from_value(saved)?,
            None => Self {
                profiles: vec![Profile {
                    id: "modded".into(),
                    name: "Modded".into(),
                    ..Default::default()
                }],
                ..Default::default()
            },
        };
        r.profiles.retain(|p| p.id != "vanilla");
        for p in &mut r.profiles {
            p.emoji = emoji(p.emoji.as_deref())
        }
        if r.active_profile_id != "vanilla"
            && !r.profiles.iter().any(|p| p.id == r.active_profile_id)
        {
            r.fallback();
        }
        r.profiles.insert(
            0,
            Profile {
                id: "vanilla".into(),
                name: "Vanilla".into(),
                is_builtin: true,
                emoji: emoji(r.vanilla_emoji.as_deref()),
                ..Default::default()
            },
        );
        r.profiles.sort_by_key(|p| {
            r.profile_order
                .iter()
                .position(|id| id == &p.id)
                .unwrap_or(usize::MAX)
        });
        Ok(r)
    }
    fn fallback(&mut self) {
        self.active_profile_id = self
            .profiles
            .iter()
            .find(|p| !p.is_builtin)
            .map(|p| p.id.clone())
            .unwrap_or_else(|| "vanilla".into());
    }
    pub fn save(&self, dir: &Path) -> Fallible<()> {
        let users: Vec<_> = self.profiles.iter().filter(|p| !p.is_builtin).collect();
        let order: Vec<_> = self.profiles.iter().map(|p| &p.id).collect();
        save(
            &dir.join("profiles.json"),
            json!({
                "schema_version":1,"profiles":users,"active_profile_id":self.active_profile_id,
                "profile_order":order,"vanilla_emoji":self.get("vanilla")?.emoji
            }),
        )
    }
    pub fn get(&self, id: &str) -> Fallible<&Profile> {
        self.profiles
            .iter()
            .find(|p| p.id == id)
            .ok_or_else(|| anyhow!("Profile not found: {id}"))
    }
    fn create(&mut self, name: &str, icon: Option<String>, mods: Vec<String>) -> Fallible<()> {
        let name = name.trim();
        ensure!(!name.is_empty(), "Profile name cannot be empty");
        let slug = name
            .to_ascii_lowercase()
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("-");
        let base = match slug.as_str() {
            "" => "profile",
            "vanilla" => "vanilla-custom",
            s => s,
        };
        let mut id = base.to_string();
        let mut i = 2;
        while self.get(&id).is_ok() {
            id = format!("{base}-{i}");
            i += 1;
        }
        self.active_profile_id = id.clone();
        self.profiles.push(Profile {
            id,
            name: name.into(),
            emoji: icon,
            enabled_mod_ids: mods,
            is_builtin: false,
        });
        Ok(())
    }
    pub fn edit(&mut self, dir: &Path, cmd: &str, args: &Value) -> Fallible<()> {
        match cmd {
            "create_profile" => self.create(text(&args[0])?, emoji(args[1].as_str()), vec![])?,
            "reorder_profiles" => {
                let ids: Vec<String> = serde_json::from_value(args[0].clone())?;
                ensure!(
                    ids.len() == self.profiles.len()
                        && self.profiles.iter().all(|p| ids.contains(&p.id)),
                    "Profile order must include every profile exactly once"
                );
                self.profiles
                    .sort_by_key(|p| ids.iter().position(|id| id == &p.id));
            }
            _ => {
                let id = text(&args[0])?;
                let pos = self
                    .profiles
                    .iter()
                    .position(|p| p.id == id)
                    .ok_or_else(|| anyhow!("Profile not found: {id}"))?;
                let p = &mut self.profiles[pos];
                match cmd {
                    "select_profile" => self.active_profile_id = id.into(),
                    "set_profile_emoji" => p.emoji = emoji(args[1].as_str()),
                    "duplicate_profile" => {
                        let copy = p.clone();
                        self.create(
                            &format!("{} Copy", copy.name),
                            copy.emoji,
                            copy.enabled_mod_ids,
                        )?;
                    }
                    _ if p.is_builtin => anyhow::bail!("Vanilla is read-only"),
                    "rename_profile" => p.name = text(&args[1])?.trim().into(),
                    "delete_profile" => {
                        self.profiles.remove(pos);
                        if self.active_profile_id == id {
                            self.fallback()
                        }
                    }
                    "toggle_mod" => {
                        let mid = text(&args[1])?;
                        let enabled = args[2]
                            .as_bool()
                            .ok_or_else(|| anyhow!("Expected enabled flag"))?;
                        if enabled {
                            if !p.enabled_mod_ids.iter().any(|m| m == mid) {
                                p.enabled_mod_ids.push(mid.into())
                            }
                        } else {
                            p.enabled_mod_ids.retain(|m| m != mid)
                        }
                    }
                    "enable_missing_dependencies" => {
                        let packs = library::scan(&dir.join("library"));
                        let missing = library::missing(
                            &packs,
                            &p.enabled_mod_ids,
                            settings(dir)?["include_smapi_builtins"] == true,
                        );
                        for d in missing {
                            if !args[1].is_null() && args[1] != d["mod_id"] {
                                continue;
                            }
                            if let Some(mid) = d["available_mod_id"].as_str() {
                                if !p.enabled_mod_ids.iter().any(|m| m == mid) {
                                    p.enabled_mod_ids.push(mid.into())
                                }
                            }
                        }
                    }
                    _ => anyhow::bail!("Unknown profile operation"),
                }
            }
        }
        self.save(dir)
    }
}
pub fn text(v: &Value) -> Fallible<&str> {
    v.as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| anyhow!("Expected non-empty text"))
}
pub fn defaults(status: &Value) -> Vec<std::path::PathBuf> {
    let Some(game) = status["game_dir"].as_str() else {
        return vec![];
    };
    let dir = Path::new(game).join("Mods");
    library::scan(&dir)
        .into_iter()
        .filter(|m| !matches!(m.id.as_str(), "ConsoleCommands" | "SaveBackup"))
        .map(|m| dir.join(m.id))
        .collect()
}
pub fn load(home: &Path, status_only: bool, game: Option<&Value>) -> Fallible<Value> {
    let dir = platform::data_dir(home);
    let settings = settings(&dir)?;
    let status = platform::status(home, settings["game_dir_override"].as_str());
    if status_only {
        return Ok(status);
    }
    let registry = Registry::load(&dir)?;
    let mods = library::scan(&dir.join("library"));
    let enabled = &registry.get(&registry.active_profile_id)?.enabled_mod_ids;
    let missing = library::missing(&mods, enabled, settings["include_smapi_builtins"] == true);
    let count = if !mods.is_empty() || settings["dismissed_first_run_import"] == true {
        0
    } else {
        defaults(&status).len()
    };
    Ok(json!({
        "status":status,"settings":settings,"profiles":registry.profiles,"active_profile_id":registry.active_profile_id,
        "mods":mods,"missing_dependencies":missing,"game_state":game.cloned().unwrap_or_else(||json!({"running":false,"profile_id":null,"pid":null})),
        "existing_default_mods_count":count
    }))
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
        Registry::load(&data)
            .unwrap()
            .edit(&data, "select_profile", &json!(["vanilla"]))
            .unwrap();
        let vanilla = load(home.path(), false, None).unwrap();
        assert_eq!(vanilla["missing_dependencies"], json!([]));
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
