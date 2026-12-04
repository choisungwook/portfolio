//! The invoke surface. Everything that touches the disk, launches a process or
//! writes the clipboard is here, so the page needs no plugin permissions.

use launcher_core::App;
use std::path::PathBuf;
use tauri::{AppHandle, LogicalSize, Manager, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

fn home(app: &AppHandle) -> PathBuf {
    app.path().home_dir().unwrap_or_default()
}

/// Rescanned on every show; a few hundred entries take milliseconds, and a
/// fresh scan means a just-installed app is there without a restart.
#[tauri::command]
pub fn apps_list(app: AppHandle) -> Vec<App> {
    let home = home(&app);
    #[cfg(target_os = "macos")]
    {
        let dirs = [
            PathBuf::from("/Applications"),
            PathBuf::from("/System/Applications"),
            home.join("Applications"),
        ];
        let mut apps = launcher_core::scan_files(&dirs, "app", 2);
        // Finder lives among system daemons, so it is picked out by itself.
        let core = [PathBuf::from("/System/Library/CoreServices")];
        apps.extend(
            launcher_core::scan_files(&core, "app", 0)
                .into_iter()
                .filter(|a| a.name == "Finder"),
        );
        apps
    }
    #[cfg(target_os = "windows")]
    {
        let mut dirs = vec![home.join(r"AppData\Roaming\Microsoft\Windows\Start Menu\Programs")];
        if let Some(data) = std::env::var_os("ProgramData") {
            dirs.push(PathBuf::from(data).join(r"Microsoft\Windows\Start Menu\Programs"));
        }
        launcher_core::scan_files(&dirs, "lnk", 4)
    }
    #[cfg(target_os = "linux")]
    {
        let dirs = [
            home.join(".local/share/applications"),
            home.join(".local/share/flatpak/exports/share/applications"),
            PathBuf::from("/var/lib/flatpak/exports/share/applications"),
            PathBuf::from("/var/lib/snapd/desktop/applications"),
            PathBuf::from("/usr/local/share/applications"),
            PathBuf::from("/usr/share/applications"),
        ];
        launcher_core::scan_desktop_entries(&dirs)
    }
}

/// Takes a path, never a command line. On Linux only a .desktop file's own
/// Exec line runs. On macOS and Windows the path goes to the system opener,
/// which runs executables too; the page only sends paths from apps_list, and
/// the CSP keeps any other script out of the page.
#[tauri::command]
pub fn app_open(app: AppHandle, path: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        let entry = launcher_core::parse_desktop_entry(&text).ok_or("not an application entry")?;
        // The trailing & lets sh return at once, so the app is reparented to
        // init and no zombie is left behind here.
        std::process::Command::new("sh")
            .arg("-c")
            .arg(format!("{} &", entry.exec))
            .current_dir(home(&app))
            .status()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(target_os = "linux"))]
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn web_search(app: AppHandle, query: String) -> Result<(), String> {
    let q: String = url::form_urlencoded::byte_serialize(query.as_bytes()).collect();
    app.opener()
        .open_url(format!("https://www.google.com/search?q={q}"), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn copy_text(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn launcher_hide(app: AppHandle) {
    crate::hide(&app);
}

/// The page asks for the height its rows need; the width never changes.
#[tauri::command]
pub fn launcher_resize(window: WebviewWindow, height: f64) {
    let _ = window.set_size(LogicalSize::new(680.0, height));
}

#[tauri::command]
pub fn autostart_get(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

/// Returns the new state.
#[tauri::command]
pub fn autostart_toggle(app: AppHandle) -> Result<bool, String> {
    let launcher = app.autolaunch();
    let result = if launcher.is_enabled().unwrap_or(false) {
        launcher.disable()
    } else {
        launcher.enable()
    };
    result.map_err(|e| e.to_string())?;
    Ok(launcher.is_enabled().unwrap_or(false))
}

/// Opens settings.json in the default editor. Changes apply on next start.
#[tauri::command]
pub fn settings_open(app: AppHandle) -> Result<(), String> {
    let path = crate::settings_path(&app).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_check(app: AppHandle) {
    crate::update::check(&app);
}

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}
