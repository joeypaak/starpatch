use anyhow::{Context, Result};
use serde_json::{json, Value};
use std::path::PathBuf;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, Theme, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;

pub fn emit(app: &AppHandle, kind: &str, payload: Value) {
    let _ = app.emit("starpatch:event", json!({"type":kind,"payload":payload}));
}

pub fn sync(app: &AppHandle, settings: &Value) -> Result<()> {
    app.set_theme(match settings["theme"].as_str() {
        Some("light") => Some(Theme::Light),
        Some("dark") => Some(Theme::Dark),
        _ => None,
    });
    if let Some(tray) = app.tray_by_id("starpatch") {
        tray.set_visible(settings["show_in_menu_bar"] == true)?;
    }
    emit(app, "settings_updated", settings.clone());
    Ok(())
}
pub fn pick(app: &AppHandle, folder: bool) -> Result<Option<Vec<PathBuf>>> {
    let picker = app.dialog().file();
    let files = if folder {
        picker.blocking_pick_folder().map(|p| vec![p])
    } else {
        picker
            .add_filter("Mod archives", &["zip", "7z", "rar", "gz", "tgz"])
            .blocking_pick_files()
    };
    files
        .map(|files| files.into_iter().map(|p| Ok(p.into_path()?)).collect())
        .transpose()
}
pub fn window(app: &AppHandle, cmd: &str) -> Result<Value> {
    let main = app
        .get_webview_window("main")
        .context("Main window unavailable")?;
    Ok(match cmd {
        "window_close" => {
            main.close()?;
            json!({"closed":true})
        }
        "window_minimize" => {
            main.minimize()?;
            json!({"minimized":true})
        }
        "window_toggle_zoom" => {
            if main.is_maximized()? {
                main.unmaximize()?
            } else {
                main.maximize()?
            }
            json!({"toggled":true})
        }
        "open_about_window" => {
            let reused = if let Some(win) = app.get_webview_window("about") {
                win.show()?;
                win.set_focus()?;
                true
            } else {
                WebviewWindowBuilder::new(
                    app,
                    "about",
                    WebviewUrl::App("index.html?window=about".into()),
                )
                .title("About Starpatch")
                .inner_size(360., 440.)
                .resizable(false)
                .minimizable(false)
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true)
                .center()
                .build()?;
                false
            };
            json!({"opened":true,"reused":reused})
        }
        "close_about_window" => {
            if let Some(win) = app.get_webview_window("about") {
                win.close()?
            }
            json!({"closed":true})
        }
        _ => anyhow::bail!("Unknown window command"),
    })
}

pub fn setup_tray(app: &AppHandle) -> Result<()> {
    let item = |id: &str, title: &str| MenuItem::with_id(app, id, title, true, None::<&str>);
    let play = item("play", "Play active profile")?;
    let menu = Menu::with_items(
        app,
        &[
            &item("open", "Open Starpatch")?,
            &play,
            &item("quit", "Quit Starpatch")?,
        ],
    )?;
    app.manage(play);
    TrayIconBuilder::with_id("starpatch")
        .menu(&menu)
        .title("✦")
        .tooltip("Starpatch")
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.show();
                    let _ = main.unminimize();
                    let _ = main.set_focus();
                }
            }
            "play" => emit(app, "launch_requested", json!({})),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?
        .set_visible(false)?;
    Ok(())
}

pub fn refresh_play(app: &AppHandle, state: &Value) {
    if state["settings"]["show_in_menu_bar"] != true {
        return;
    }
    let play = app.state::<MenuItem<tauri::Wry>>();
    let running = state["game_state"]["running"] == true;
    let name = state["profiles"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|p| p["id"] == state["active_profile_id"])
        .and_then(|p| p["name"].as_str())
        .unwrap_or("active profile");
    let label = if running {
        "Stardew Valley Running…".into()
    } else {
        format!("Play {name}")
    };
    let _ = play.set_text(label);
    let _ = play.set_enabled(!running);
}
