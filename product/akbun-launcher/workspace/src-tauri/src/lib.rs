mod commands;
mod tools;
mod update;

use std::path::PathBuf;
use tauri::{App, AppHandle, Emitter, Manager, PhysicalPosition, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// Passed by the login item so a start at login stays out of sight.
const HIDDEN_ARG: &str = "--hidden";

/// Hides the launcher and gives the keyboard back to the app the user was in.
/// On macOS hiding only the window would leave this app active with no window,
/// so keystrokes would go nowhere; hiding the app hands focus back.
pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
    #[cfg(target_os = "macos")]
    let _ = app.hide();
}

/// Shows the launcher if hidden, hides it if shown. The shortcut, a second
/// launch of the binary and the first start all come through here.
pub fn toggle(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if window.is_visible().unwrap_or(false) {
        hide(app);
        return;
    }
    #[cfg(target_os = "windows")]
    tools::win::remember_foreground();
    #[cfg(target_os = "macos")]
    let _ = app.show();
    tools::refresh_files(app);
    // Horizontally centred, a fifth of the way down the screen the cursor is
    // on, so the list grows downward without moving the search box.
    let monitor = app
        .cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten());
    if let (Some(monitor), Ok(size)) = (monitor, window.outer_size()) {
        let (origin, area) = (monitor.position(), monitor.size());
        let x = origin.x + (area.width as i32 - size.width as i32) / 2;
        let y = origin.y + area.height as i32 / 5;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
    let _ = window.show();
    let _ = window.set_focus();
    let _ = window.emit("launcher://shown", ());
}

pub fn settings_path(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_config_dir()?.join("settings.json"))
}

/// Reads settings.json, writing the defaults first so there is a file to edit.
fn load_settings(app: &AppHandle) -> tauri::Result<launcher_core::Settings> {
    let path = settings_path(app)?;
    if let Ok(text) = std::fs::read_to_string(&path) {
        return Ok(launcher_core::parse_settings(&text));
    }
    let settings = launcher_core::Settings::default();
    std::fs::create_dir_all(path.parent().unwrap_or(&path))?;
    std::fs::write(&path, serde_json::to_string_pretty(&settings)?)?;
    Ok(settings)
}

fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    // No dock icon: the launcher is a panel, not a window to switch to.
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);

    let settings = load_settings(app.handle())?;
    // A shortcut taken by the OS or another app must not stop the app. Running
    // the binary again still opens the launcher, which is the fallback for
    // Wayland, where apps cannot grab global keys.
    if let Err(error) = app.global_shortcut().register(settings.shortcut.as_str()) {
        eprintln!("cannot register {}: {error}", settings.shortcut);
    }
    tools::watch_clipboard(app.handle());
    if !std::env::args().any(|a| a == HIDDEN_ARG) {
        toggle(app.handle());
    }
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        // Must be first, so a second instance exits before setting anything up.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| toggle(app)))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN_ARG]),
        ))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(tools::Files::default())
        .manage(tools::Clipboard::default())
        .setup(setup)
        .on_window_event(|window, event| {
            // Clicking anywhere else dismisses the launcher.
            if let WindowEvent::Focused(false) = event {
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::apps_list,
            commands::app_open,
            commands::web_search,
            commands::copy_text,
            commands::launcher_hide,
            commands::launcher_resize,
            commands::autostart_get,
            commands::autostart_toggle,
            commands::settings_open,
            commands::update_check,
            commands::quit,
            tools::files_search,
            tools::file_open,
            tools::file_reveal,
            tools::clipboard_list,
            tools::clipboard_clear,
            tools::snippets_list,
            tools::snippets_open,
            tools::items_list,
            tools::item_open,
            tools::providers_open,
            tools::window_snap,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
