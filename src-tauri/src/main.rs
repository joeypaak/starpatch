mod desktop;
mod importer;
mod library;
mod platform;
mod state;

use anyhow::{ensure, Context, Result};
use serde_json::{json, Value};
use state::{text, Registry};
use std::sync::Mutex;
use tauri::{AppHandle, DragDropEvent, Manager, WindowEvent};

#[derive(Default)]
struct Session {
    game: Option<Value>,
    installing: bool,
}
type Shared = Mutex<Session>;

fn dispatch(app: AppHandle, cmd: &str, args: Value, code: &mut &'static str) -> Result<Value> {
    if cmd.starts_with("window_") || cmd.ends_with("_about_window") {
        *code = "WINDOW_ERROR";
        return desktop::window(&app, cmd);
    }
    let home = app.path().home_dir()?;
    let dir = platform::data_dir(&home);
    let picked = if matches!(cmd, "pick_game_dir" | "pick_and_import_mod") {
        let Some(paths) = desktop::pick(&app, cmd == "pick_game_dir" || args[0] == "folder")?
        else {
            return Ok(json!({"cancelled":true,"state":null,"result":null}));
        };
        paths
    } else {
        vec![]
    };
    // Serialize filesystem mutations and launch checks. Never hold this lock for dialogs or downloads.
    let shared = app.state::<Shared>();
    let mut session = shared.lock().unwrap();
    let snapshot = |s: &Session| -> Result<Value> {
        let state = state::load(&home, false, s.game.as_ref())?;
        desktop::refresh_play(&app, &state);
        Ok(state)
    };
    match cmd {
        "get_app_status" => return state::load(&home, true, None),
        "get_about_state" => {
            let settings = state::settings(&dir)?;
            let status = platform::status(&home, settings["game_dir_override"].as_str());
            return Ok(json!({"settings": settings, "status": status}));
        }
        "get_app_state" => {}
        "select_profile"
        | "create_profile"
        | "rename_profile"
        | "set_profile_emoji"
        | "reorder_profiles"
        | "duplicate_profile"
        | "delete_profile"
        | "toggle_mod"
        | "enable_missing_dependencies" => {
            *code = "PROFILE_ERROR";
            Registry::load(&dir)?.edit(&dir, cmd, &args)?;
        }
        "update_settings" | "reset_game_dir" | "pick_game_dir" | "dismiss_first_run_import" => {
            *code = "SETTINGS_ERROR";
            let patch = match cmd {
                "pick_game_dir" => {
                    let path = picked.first().context("No game directory")?;
                    ensure!(
                        platform::status(&home, path.to_str())["game_source"] == "custom",
                        "Invalid Stardew Valley folder"
                    );
                    json!({"game_dir_override":path})
                }
                "reset_game_dir" => json!({"game_dir_override":null}),
                "dismiss_first_run_import" => json!({"dismissed_first_run_import":true}),
                _ => args[0].clone(),
            };
            let settings = state::update(&dir, &patch)?;
            desktop::sync(&app, &settings)?;
            if cmd == "pick_game_dir" {
                return Ok(json!({"cancelled":false,"state":snapshot(&session)?}));
            }
        }
        "import_mod_paths" | "pick_and_import_mod" | "import_existing_default_mods" => {
            *code = "IMPORT_FAILED";
            let paths = match cmd {
                "import_mod_paths" => serde_json::from_value(args[0].clone())?,
                "pick_and_import_mod" => picked,
                _ => state::defaults(&state::load(&home, true, None)?),
            };
            let report =
                importer::import(&dir, paths, cmd == "import_mod_paths" && args[1] == true)?;
            if cmd == "import_existing_default_mods" {
                state::update(&dir, &json!({"dismissed_first_run_import":true}))?;
            }
            return Ok(json!({"cancelled":false,"result":report,"state":snapshot(&session)?}));
        }
        "remove_mod" => {
            *code = "REMOVE_FAILED";
            importer::remove(&dir, text(&args[0])?)?;
        }
        "reveal_path" => {
            *code = "REVEAL_FAILED";
            return platform::reveal(&state::load(&home, true, None)?, text(&args[0])?);
        }
        "launch_profile" | "install_smapi" => {
            *code = "GAME_ALREADY_RUNNING";
            ensure!(session.game.is_none(), "Stardew Valley is already running");
            *code = "SMAPI_INSTALL_IN_PROGRESS";
            ensure!(!session.installing, "Installation in progress");
            let status = state::load(&home, true, None)?;
            *code = "GAME_NOT_FOUND";
            let game = status["game_dir"]
                .as_str()
                .context("Locate Stardew Valley in System")?;
            if cmd == "install_smapi" {
                *code = "SMAPI_INSTALL_FAILED";
                ensure!(
                    status["smapi_installed"] != true,
                    "SMAPI is already installed"
                );
                session.installing = true;
                drop(session);
                let result = platform::install(game, |message, percent| {
                    desktop::emit(
                        &app,
                        "smapi_install_progress",
                        json!({"message":message,"percent":percent}),
                    )
                });
                let mut session = shared.lock().unwrap();
                session.installing = false;
                return Ok(json!({"version":result?,"state":snapshot(&session)?}));
            }
            *code = "PROFILE_ERROR";
            let registry = Registry::load(&dir)?;
            let profile = registry.get(args[0].as_str().unwrap_or(&registry.active_profile_id))?;
            *code = "SMAPI_NOT_INSTALLED";
            ensure!(
                profile.id == "vanilla" || status["smapi_installed"] == true,
                "Install SMAPI in System before launching modded profiles"
            );
            *code = "VANILLA_NOT_FOUND";
            ensure!(
                profile.id != "vanilla" || status["vanilla_executable"].is_string(),
                "Missing vanilla executable"
            );
            *code = "LAUNCH_FAILED";
            let mut child = platform::launch(
                &dir,
                &status,
                profile,
                state::settings(&dir)?["include_smapi_builtins"] == true,
            )?;
            let id = profile.id.clone();
            session.game = Some(json!({"running":true,"profile_id":id,"pid":child.id()}));
            let handle = app.clone();
            std::thread::spawn(move || {
                let exit = child.wait().ok().and_then(|s| s.code()).unwrap_or(-1);
                handle.state::<Shared>().lock().unwrap().game = None;
                desktop::emit(
                    &handle,
                    "game_exited",
                    json!({"exit_code":exit,"profile_id":id}),
                );
            });
        }
        _ => anyhow::bail!("Unknown backend command"),
    }
    snapshot(&session)
}

async fn invoke(app: AppHandle, command: &'static str, args: Value) -> Value {
    tauri::async_runtime::spawn_blocking(move || {
        let mut code = "STATE_LOAD_FAILED";
        match dispatch(app, command, args, &mut code) {
            Ok(data) => json!({"ok":true,"data":data}),
            Err(e) => json!({"ok":false,"error":{"code":code,"message":format!("{e:#}")}}),
        }
    })
    .await
    .unwrap_or_else(|e| json!({"ok":false,"error":{"code":"IPC_FAILED","message":e.to_string()}}))
}

// Register only the client commands listed here. Each receives the existing positional args.
macro_rules! commands {
    ($($name:ident),*) => {
        $(
            #[tauri::command]
            async fn $name(app: AppHandle, args: Value) -> Value {
                invoke(app, stringify!($name), args).await
            }
        )*
        fn register(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
            builder.invoke_handler(tauri::generate_handler![desktop::titlebar_height, $($name),*])
        }
    }
}
commands!(
    get_app_status,
    get_app_state,
    select_profile,
    create_profile,
    rename_profile,
    set_profile_emoji,
    reorder_profiles,
    duplicate_profile,
    delete_profile,
    toggle_mod,
    enable_missing_dependencies,
    pick_and_import_mod,
    import_mod_paths,
    import_existing_default_mods,
    dismiss_first_run_import,
    remove_mod,
    launch_profile,
    pick_game_dir,
    reset_game_dir,
    install_smapi,
    reveal_path,
    update_settings,
    window_close,
    window_minimize,
    window_toggle_zoom,
    open_about_window,
    get_about_state,
    show_about_window,
    close_about_window
);

fn main() {
    register(tauri::Builder::default())
        .manage(Shared::default())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            desktop::setup_tray(app.handle())?;
            let dir = platform::data_dir(&app.path().home_dir()?);
            if let Ok(settings) = state::settings(&dir) {
                desktop::sync(app.handle(), &settings)?
            }
            Ok(())
        })
        .on_window_event(|view, event| {
            if view.label() != "main" {
                return;
            }
            if matches!(event, WindowEvent::Destroyed) {
                view.app_handle().exit(0)
            }
            if let WindowEvent::DragDrop(event) = event {
                match event {
                    DragDropEvent::Enter { paths, .. } if !paths.is_empty() => {
                        desktop::emit(view.app_handle(), "files_entered", json!({}))
                    }
                    DragDropEvent::Leave => {
                        desktop::emit(view.app_handle(), "files_left", json!({}))
                    }
                    DragDropEvent::Drop { paths, .. } => {
                        desktop::emit(view.app_handle(), "files_dropped", json!({"paths":paths}))
                    }
                    _ => {}
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("failed to start Starpatch");
}

#[cfg(test)]
mod tests;
