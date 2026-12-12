use super::*;
use std::{
    fs,
    os::unix::fs::{symlink, PermissionsExt},
    path::Path,
    process::Command,
};
use tempfile::tempdir;

fn edit(dir: &Path, op: &str, args: Value) -> Result<()> {
    Registry::load(dir)?.edit(dir, op, &args)
}

fn pack(dir: &Path, manifest: &str) -> Result<()> {
    fs::create_dir_all(dir)?;
    fs::write(dir.join("manifest.json"), manifest)?;
    Ok(())
}

#[test]
fn profile_lifecycle_and_builtin_protection() -> Result<()> {
    let tmp = tempdir()?;
    let dir = tmp.path();
    edit(dir, "create_profile", json!([" Farm! ", "🌱"]))?;
    edit(dir, "toggle_mod", json!(["farm", "Weather", true]))?;
    edit(dir, "duplicate_profile", json!(["farm"]))?;
    edit(dir, "rename_profile", json!(["farm-copy", "New"]))?;
    edit(dir, "set_profile_emoji", json!(["vanilla", "⭐"]))?;
    let r = Registry::load(dir)?;
    assert_eq!(r.active_profile_id, "farm-copy");
    assert_eq!(r.get("farm-copy")?.enabled_mod_ids, ["Weather"]);
    assert_eq!(json!(r.get("farm-copy")?)["emoji"], "🌱");
    assert_eq!(json!(r.get("vanilla")?)["emoji"], "⭐");
    for op in [
        "rename_profile",
        "delete_profile",
        "toggle_mod",
        "enable_missing_dependencies",
    ] {
        assert!(edit(dir, op, json!(["vanilla", "Invalid", true])).is_err());
    }
    edit(dir, "delete_profile", json!(["farm-copy"]))?;
    assert_eq!(Registry::load(dir)?.active_profile_id, "modded");
    edit(dir, "delete_profile", json!(["farm"]))?;
    edit(dir, "delete_profile", json!(["modded"]))?;
    assert_eq!(Registry::load(dir)?.active_profile_id, "vanilla");
    Ok(())
}

#[test]
fn legacy_profile_order_and_invalid_permutations() -> Result<()> {
    let tmp = tempdir()?;
    let dir = tmp.path();
    let path = dir.join("profiles.json");
    fs::write(
        &path,
        r#"{"profiles":[{"id":"farm","name":"Farm"}],"active_profile_id":"farm"}"#,
    )?;
    assert_eq!(Registry::load(dir)?.profiles[0].id, "vanilla");
    edit(dir, "reorder_profiles", json!([["farm", "vanilla"]]))?;
    let data = fs::read(&path)?;
    let stored: Value = serde_json::from_slice(&data)?;
    assert_eq!(stored["profiles"].as_array().unwrap().len(), 1);
    assert_eq!(stored["profile_order"], json!(["farm", "vanilla"]));
    assert_eq!(Registry::load(dir)?.profiles[0].id, "farm");
    for order in [
        json!(["farm"]),
        json!(["farm", "farm"]),
        json!(["farm", "unknown"]),
    ] {
        assert!(edit(dir, "reorder_profiles", json!([order])).is_err());
        assert_eq!(data, fs::read(&path)?);
    }
    Ok(())
}

#[test]
fn settings_are_validated_before_persistence() -> Result<()> {
    let tmp = tempdir()?;
    let dir = tmp.path();
    let saved = state::update(
        dir,
        &json!({"language":"ko","theme":"dark","color_scheme":"everforest","show_in_menu_bar":true}),
    )?;
    assert_eq!(saved["language"], "ko");
    assert_eq!(saved["include_smapi_builtins"], true);
    assert!(state::update(dir, &json!({"theme":"unknown"})).is_err());
    assert_eq!(state::settings(dir)?, saved);
    state::update(dir, &json!({"color_scheme":"nord"}))?;
    assert_eq!(state::settings(dir)?["color_scheme"], "nord");
    Ok(())
}

#[test]
fn archive_import_replacement_and_removal() -> Result<()> {
    let tmp = tempdir()?;
    let dir = tmp.path().join("data");
    let archive = tmp.path().join("weather.zip");
    let folder = tmp.path().join("Weather");
    pack(
        &folder,
        "{Name:'Weather',UniqueID:'test.Weather',Version:'1'}",
    )?;
    assert!(Command::new("/usr/bin/tar")
        .current_dir(tmp.path())
        .args(["--format=zip", "-cf", "weather.zip", "Weather"])
        .status()?
        .success());
    let report = json!(importer::import(&dir, vec![archive.clone()], false)?);
    assert_eq!(report["imported"][0]["id"], "Weather", "{report}");
    assert!(archive.exists());
    edit(&dir, "toggle_mod", json!(["modded", "Weather", true]))?;
    edit(&dir, "duplicate_profile", json!(["modded"]))?;
    let new = tmp.path().join("Weather2");
    pack(&new, "{Name:'Rain',UniqueID:'Test.weather',Version:'2'}")?;
    let conflict = json!(importer::import(&dir, vec![new.clone()], false)?);
    assert_eq!(conflict["conflicts"][0]["existing_mod_id"], "Weather");
    let updated = json!(importer::import(&dir, vec![new.clone()], true)?);
    assert_eq!(updated["replaced"][0]["version"], "2");
    assert!(new.join("manifest.json").exists());
    let r = Registry::load(&dir)?;
    for id in ["modded", "modded-copy"] {
        assert_eq!(r.get(id)?.enabled_mod_ids, ["Weather"])
    }
    assert!(importer::remove(&dir, "../Weather").is_err());
    importer::remove(&dir, "Weather")?;
    assert!(Registry::load(&dir)?
        .profiles
        .iter()
        .all(|p| p.enabled_mod_ids.is_empty()));
    assert!(folder.exists());
    Ok(())
}

#[test]
fn rejects_linked_sources_and_recursive_imports() -> Result<()> {
    let tmp = tempdir()?;
    let source = tmp.path().join("source");
    pack(&source, "{Name:'Example'}")?;
    symlink(tmp.path(), source.join("unsafe"))?;
    let dir = tmp.path().join("data");
    let report = json!(importer::import(
        &dir,
        vec![source, tmp.path().to_owned()],
        false
    )?);
    assert_eq!(report["errors"].as_array().unwrap().len(), 2);
    assert!(library::scan(&dir.join("library")).is_empty());
    Ok(())
}

#[test]
fn default_mods_and_nested_dependencies() -> Result<()> {
    let tmp = tempdir()?;
    let home = tmp.path();
    let dir = platform::data_dir(home);
    let game = home.join("Game");
    pack(
        &game.join("Mods/ConsoleCommands"),
        "{Name:'ConsoleCommands'}",
    )?;
    pack(
        &game.join("Mods/Pack/A"),
        "{Name:'A',Dependencies:[{UniqueID:'SMAPI.SaveBackup'},{UniqueID:'Loader'}]}",
    )?;
    pack(
        &game.join("Mods/Pack/B"),
        "{Name:'B',ContentPackFor:{UniqueID:'loader'}}",
    )?;
    fs::write(game.join("StardewValley"), "")?;
    state::update(&dir, &json!({"game_dir_override":game}))?;
    let initial = state::load(home, false, None)?;
    assert_eq!(initial["existing_default_mods_count"], 1);
    importer::import(&dir, state::defaults(&initial["status"]), false)?;
    pack(&dir.join("library/Loader"), "{Name:'Loader'}")?;
    edit(&dir, "toggle_mod", json!(["modded", "Pack", true]))?;
    let loaded = state::load(home, false, None)?;
    assert_eq!(loaded["missing_dependencies"].as_array().unwrap().len(), 1);
    edit(
        &dir,
        "enable_missing_dependencies",
        json!(["modded", "Pack"]),
    )?;
    assert_eq!(
        state::load(home, false, None)?["missing_dependencies"],
        json!([])
    );
    Ok(())
}

#[test]
fn launch_builds_links_only_for_modded_profiles() -> Result<()> {
    let tmp = tempdir()?;
    let dir = tmp.path().join("data");
    let game = tmp.path().join("Game");
    fs::create_dir_all(game.join("Mods/ConsoleCommands"))?;
    for name in ["StardewValley-original", "StardewModdingAPI"] {
        let bin = game.join(name);
        fs::write(&bin, "#!/bin/sh\nprintf '%s\\n' \"$0\" \"$@\" > args\n")?;
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o755))?;
    }
    let status = platform::status(tmp.path(), game.to_str());
    pack(&dir.join("library/Enabled"), "{Name:'Enabled'}")?;
    pack(&dir.join("library/Disabled"), "{Name:'Disabled'}")?;
    edit(&dir, "toggle_mod", json!(["modded", "Enabled", true]))?;
    let r = Registry::load(&dir)?;
    let run = |id, builtins| -> Result<String> {
        assert!(platform::launch(&dir, &status, r.get(id)?, builtins)?
            .wait()?
            .success());
        Ok(fs::read_to_string(game.join("args"))?)
    };
    assert!(run("vanilla", true)?.contains("StardewValley-original"));
    let stage = dir.join("staging");
    assert!(!stage.exists());
    assert!(run("modded", true)?.contains(&format!("--mods-path\n{}", stage.display())));
    assert!(stage.join("Enabled").is_symlink());
    assert!(stage.join("ConsoleCommands").is_symlink());
    assert!(!stage.join("Disabled").exists());
    run("modded", false)?;
    assert!(!stage.join("ConsoleCommands").exists());
    assert!(game.join("Mods/ConsoleCommands").is_dir());
    Ok(())
}
