use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub fn data_dir(home: &Path) -> PathBuf {
    home.join("Library/Application Support/Starpatch")
}

fn resolve(root: &Path) -> Option<PathBuf> {
    [
        root.to_owned(),
        root.join("Contents/MacOS"),
        root.join("Stardew Valley.app/Contents/MacOS"),
    ]
    .into_iter()
    .find(|dir| {
        [
            "StardewModdingAPI",
            "StardewValley-original",
            "StardewValley",
        ]
        .iter()
        .any(|name| dir.join(name).is_file())
    })
}

pub fn status(home: &Path, custom: Option<&str>) -> Value {
    let data = data_dir(home);
    let steam = home
        .join("Library/Application Support/Steam/steamapps/common/Stardew Valley/Contents/MacOS");
    let (game, source) = custom
        .and_then(|p| resolve(Path::new(p)))
        .map(|p| (Some(p), "custom"))
        .or_else(|| resolve(&steam).map(|p| (Some(p), "steam")))
        .or_else(|| {
            resolve(Path::new("/Applications/Stardew Valley.app")).map(|p| (Some(p), "gog"))
        })
        .unwrap_or((None, "none"));
    let binary = |name: &str| game.as_ref().map(|p| p.join(name)).filter(|p| p.is_file());
    let smapi = binary("StardewModdingAPI");
    let vanilla = smapi
        .as_ref()
        .and_then(|_| binary("StardewValley-original"))
        .or_else(|| binary("StardewValley"));
    json!({
        "app_version":env!("CARGO_PKG_VERSION"),"platform":"macos","app_data_dir":data,
        "library_dir":data.join("library"),"staging_dir":data.join("staging"),
        "game_found":game.is_some(),"game_dir":game,"game_source":source,
        "smapi_installed":smapi.is_some(),"smapi_path":smapi,"vanilla_executable":vanilla,
        "smapi_log_path":home.join(".config/StardewValley/ErrorLogs/SMAPI-latest.txt"),
        "use_custom_traffic_lights":false
    })
}
