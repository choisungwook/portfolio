mod commands;

use commands::AppState;
use tauri::http::{Response, StatusCode};
use tauri::Manager;

/// Injected into every shot page so the app can drive and capture it across
/// origins. The same file is served by server.mjs in the web app.
const BRIDGE: &str = include_str!("../../src/bridge.js");

pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }

    builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(tauri_plugin_process::init())
            .plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .manage(AppState::default())
        // scene:// serves the open folder only. Being its own origin keeps the
        // shots' scripts away from the app's IPC.
        .register_uri_scheme_protocol("scene", |ctx, request| {
            let dir = ctx.app_handle().state::<AppState>().project.lock().unwrap().clone();
            let not_found = || Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()).unwrap();
            let Some(dir) = dir else { return not_found() };
            let Some(path) = edithtmlvideo_core::resolve_in(&dir, request.uri().path()) else { return not_found() };
            let Ok(bytes) = std::fs::read(&path) else { return not_found() };
            let mime = edithtmlvideo_core::mime(&path);
            let body = if mime.starts_with("text/html") {
                edithtmlvideo_core::inject_bridge(&String::from_utf8_lossy(&bytes), BRIDGE).into_bytes()
            } else {
                bytes
            };
            Response::builder()
                .header("content-type", mime)
                .header("cache-control", "no-store")
                .body(body)
                .unwrap()
        })
        .setup(|_app| {
            #[cfg(debug_assertions)]
            if let Some(window) = _app.get_webview_window("main") {
                window.open_devtools();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::launch_args,
            commands::finish_launch,
            commands::save_snapshot,
            commands::open_project,
            commands::write_file,
            commands::trash_file,
            commands::export_start,
            commands::export_frame,
            commands::export_finish,
            commands::export_cancel,
            commands::reveal,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
