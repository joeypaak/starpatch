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

use anyhow::{ensure, Context, Result};
use std::{
    fs,
    io::{BufRead, BufReader},
    os::unix::fs::{symlink, PermissionsExt},
    process::{Child, Command, Stdio},
};
use walkdir::WalkDir;

pub fn extract(source: &Path, dest: &Path) -> Result<()> {
    // bsdtar's default secure extraction rejects traversal through .. and symlinks.
    let out = Command::new("/usr/bin/tar")
        .args(["--no-same-owner", "--no-same-permissions", "-xf"])
        .arg(source)
        .arg("-C")
        .arg(dest)
        .stdin(Stdio::null())
        .output()?;
    ensure!(
        out.status.success(),
        "Unsupported, encrypted or invalid archive: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    for entry in WalkDir::new(dest) {
        let kind = entry?.file_type();
        ensure!(
            kind.is_file() || kind.is_dir(),
            "Archive contains links or special files"
        );
    }
    Ok(())
}
pub fn launch(
    dir: &Path,
    status: &Value,
    p: &crate::state::Profile,
    builtins: bool,
) -> Result<Child> {
    let game = Path::new(status["game_dir"].as_str().context("Game not found")?);
    let mut cmd = if p.id == "vanilla" {
        Command::new(
            status["vanilla_executable"]
                .as_str()
                .context("Vanilla executable not found")?,
        )
    } else {
        let mut cmd = Command::new(
            status["smapi_path"]
                .as_str()
                .context("SMAPI is required for modded profiles")?,
        );
        let staging = dir.join("staging");
        ensure!(
            !staging.is_symlink(),
            "Refusing to replace a linked staging directory"
        );
        fs::create_dir_all(dir)?;
        let tmp = tempfile::tempdir_in(dir)?;
        let next = tmp.path().join("next");
        fs::create_dir(&next)?;
        let link = |source: PathBuf| -> Result<()> {
            let target = next.join(source.file_name().context("Invalid mod path")?);
            if source.is_dir() && !target.exists() {
                symlink(source, target)?
            }
            Ok(())
        };
        if builtins {
            for name in ["ConsoleCommands", "SaveBackup"] {
                link(game.join("Mods").join(name))?
            }
        }
        for pack in crate::library::scan(&dir.join("library")) {
            if p.enabled_mod_ids.contains(&pack.id) {
                link(dir.join("library").join(pack.id))?
            }
        }
        if staging.exists() {
            fs::rename(&staging, tmp.path().join("old"))?;
        }
        fs::rename(next, &staging)?;
        cmd.arg("--mods-path").arg(staging);
        cmd
    };
    Ok(cmd.current_dir(game).spawn()?)
}

pub fn reveal(status: &Value, kind: &str) -> Result<Value> {
    let key = match kind {
        "game" => "game_dir",
        "library" => "library_dir",
        "staging" => "staging_dir",
        "app_data" => "app_data_dir",
        "smapi_log" => "smapi_log_path",
        _ => anyhow::bail!("Unknown path"),
    };
    let target = status[key].as_str().context("Path unavailable")?;
    if matches!(kind, "library" | "staging" | "app_data") {
        fs::create_dir_all(target)?
    }
    ensure!(
        Command::new("/usr/bin/open")
            .arg(target)
            .status()?
            .success(),
        "Could not open {target}"
    );
    Ok(json!({"opened":target}))
}

fn download(url: &str, dest: &Path) -> Result<()> {
    let out = Command::new("/usr/bin/curl")
        .args([
            "-q",
            "-fsSL",
            "--proto",
            "=https",
            "--max-time",
            "120",
            "-A",
            "Starpatch",
            "-o",
        ])
        .arg(dest)
        .arg(url)
        .output()?;
    ensure!(
        out.status.success(),
        "SMAPI download failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    Ok(())
}
pub fn install(game: &str, progress: impl Fn(&str, Option<u8>)) -> Result<String> {
    install_with(game, progress, download)
}

fn install_with(
    game: &str,
    progress: impl Fn(&str, Option<u8>),
    download: impl Fn(&str, &Path) -> Result<()>,
) -> Result<String> {
    let tmp = tempfile::tempdir()?;
    let release = tmp.path().join("release.json");
    progress("Checking the latest SMAPI release…", Some(5));
    download(
        "https://api.github.com/repos/Pathoschild/SMAPI/releases/latest",
        &release,
    )?;
    let data: Value = serde_json::from_slice(&fs::read(release)?)?;
    let version = data["tag_name"]
        .as_str()
        .context("Missing release version")?;
    let url = data["assets"]
        .as_array()
        .into_iter()
        .flatten()
        .find_map(|a| {
            let name = a["name"].as_str()?.to_ascii_lowercase();
            if name.contains("installer") && name.ends_with(".zip") {
                a["browser_download_url"].as_str()
            } else {
                None
            }
        })
        .context("Missing SMAPI installer archive")?;
    ensure!(
        url.starts_with("https://github.com/Pathoschild/SMAPI/releases/download/"),
        "Unexpected installer URL"
    );
    let archive = tmp.path().join("installer.zip");
    progress(&format!("Downloading SMAPI {version}…"), Some(15));
    download(url, &archive)?;
    progress("Extracting installer…", Some(75));
    let dest = tmp.path().join("release");
    fs::create_dir(&dest)?;
    extract(&archive, &dest)?;
    let bin = WalkDir::new(dest)
        .into_iter()
        .flatten()
        .find(|e| e.path().ends_with("internal/macOS/SMAPI.Installer"))
        .context("Missing macOS installer")?
        .into_path();
    fs::set_permissions(&bin, fs::Permissions::from_mode(0o755))?;
    progress("Installing SMAPI…", Some(85));
    let mut child = Command::new(&bin)
        .current_dir(bin.parent().unwrap())
        .args(["--install", "--no-prompt", "--game-path", game])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()?;
    for line in BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
    {
        progress(&line, None);
    }
    ensure!(
        child.wait()?.success() && Path::new(game).join("StardewModdingAPI").is_file(),
        "SMAPI installation failed"
    );
    progress("SMAPI installed", Some(100));
    Ok(version.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn installs_offline_fixture_with_progress() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        let folder = root.join("internal/macOS");
        fs::create_dir_all(&folder)?;
        fs::write(
            folder.join("SMAPI.Installer"),
            r#"#!/bin/sh
[ "$1" = "--install" ] && [ "$2" = "--no-prompt" ] && [ "$3" = "--game-path" ] || exit 2
echo progress
touch "$4/StardewModdingAPI"
"#,
        )?;
        let messages = std::cell::RefCell::new(vec![]);
        let version = install_with(
            root.to_str().unwrap(),
            |msg, _| messages.borrow_mut().push(msg.to_owned()),
            |url, dest| {
                if url.ends_with("latest") {
                    fs::write(dest,json!({"tag_name":"fixture","assets":[{"name":"SMAPI-installer.zip","browser_download_url":"https://github.com/Pathoschild/SMAPI/releases/download/test/test.zip"}]}).to_string())?;
                } else {
                    ensure!(
                        Command::new("/usr/bin/tar")
                            .current_dir(root)
                            .args(["--format=zip", "-cf"])
                            .arg(dest)
                            .arg("internal")
                            .status()?
                            .success(),
                        "fixture archive failed"
                    );
                }
                Ok(())
            },
        )?;
        assert_eq!(version, "fixture");
        assert!(messages.borrow().iter().any(|m| m == "progress"));
        Ok(())
    }
}
