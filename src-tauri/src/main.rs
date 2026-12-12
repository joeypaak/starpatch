mod library;
mod platform;
mod state;
use serde_json::{json, Value};
use tauri::Manager;

fn response(result: Result<Value, String>) -> Value {
    match result {
        Ok(data) => json!({"ok":true,"data":data}),
        Err(message) => json!({"ok":false,"error":{"code":"STATE_LOAD_FAILED","message":message}}),
    }
}

async fn snapshot(app: tauri::AppHandle, status_only: bool, selected: Option<String>) -> Value {
    response(
        tauri::async_runtime::spawn_blocking(move || {
            if !cfg!(target_os = "macos") {
                return Err("The Rust preview currently supports macOS only".into());
            }
            let home = app.path().home_dir().map_err(|e| e.to_string())?;
            state::load(&home, status_only, selected)
        })
        .await
        .unwrap_or_else(|e| Err(e.to_string())),
    )
}

#[tauri::command]
async fn get_app_status(app: tauri::AppHandle) -> Value {
    snapshot(app, true, None).await
}

#[tauri::command]
async fn get_app_state(app: tauri::AppHandle, selected: Option<String>) -> Value {
    snapshot(app, false, selected).await
}

#[tauri::command]
fn window_toggle_zoom(window: tauri::Window) -> Value {
    response(
        window
            .is_maximized()
            .and_then(|max| {
                if max {
                    window.unmaximize()
                } else {
                    window.maximize()
                }
            })
            .map(|_| json!({"toggled":true}))
            .map_err(|e| e.to_string()),
    )
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_app_status,
            get_app_state,
            window_toggle_zoom
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Starpatch");
}
