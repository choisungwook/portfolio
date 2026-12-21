//! The window. It starts the same local server as `akbun-storyboard serve` inside
//! this process and shows its page. The page is plain web and calls no Tauri API.

use akbun_storyboard::{data_dir, home, install, web};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::menu::{Menu, MenuItem};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::UpdaterExt;

type Fallible<T> = Result<T, Box<dyn std::error::Error>>;

const CHECK_UPDATES: &str = "check-updates";

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            add_menu(app.handle())?;
            open_window(app, &web::start_local(&data_dir()).map_err(|e| format!("{e:#}"))?)?;
            // On its own thread: it runs the command it finds, which may be slow the first time.
            std::thread::spawn(set_up_agents);
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == CHECK_UPDATES {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = update(&app).await {
                        app.dialog().message(format!("The update check failed.\n\n{e}")).kind(MessageDialogKind::Error).show(|_| ());
                    }
                });
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running akbun-storyboard");
}

/// The command agents use arrives with the app. The Connect AI panel shows the
/// outcome, so a failure here needs no dialog.
fn set_up_agents() {
    let Ok(exe) = std::env::current_exe() else { return };
    let home = home();
    if !install::is_installed_app(&home, &exe) {
        return;
    }
    #[cfg(unix)]
    if let Err(e) = install::link_cli(&home, &exe) {
        eprintln!("cli: {e:#}");
    }
    install::refresh_skill(&home);
}

/// The system's standard menu, with the update check where macOS apps keep it.
fn add_menu(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::default(app)?;
    let check = MenuItem::with_id(app, CHECK_UPDATES, "Check for Updates…", true, None::<&str>)?;
    if let Some(first) = menu.items()?.first().and_then(|i| i.as_submenu().cloned()) {
        first.insert(&check, 1)?;
    }
    app.set_menu(menu)?;
    Ok(())
}

/// A webview ignores new-window links and downloads unless the app handles them:
/// links go to the default browser, downloads to the Downloads folder.
fn open_window(app: &tauri::App, url: &str) -> Fallible<()> {
    let downloads = app.path().download_dir().ok();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.parse()?))
        .title("akbun-storyboard")
        .inner_size(1440.0, 900.0)
        .min_inner_size(720.0, 480.0)
        // The page takes dropped images itself; Tauri's handler would swallow them.
        .disable_drag_drop_handler()
        .on_new_window(|url, _| {
            if matches!(url.scheme(), "http" | "https") {
                let _ = open_command().arg(url.as_str()).spawn();
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_, event| {
            if let (DownloadEvent::Requested { destination, .. }, Some(dir)) = (event, &downloads) {
                let name = destination.file_name().map(PathBuf::from).unwrap_or_else(|| "storyboard".into());
                *destination = unused(dir, &name);
            }
            true
        })
        .build()?;
    Ok(())
}

fn open_command() -> Command {
    Command::new(if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(windows) {
        "explorer"
    } else {
        "xdg-open"
    })
}

/// `a.zip`, then `a 2.zip`, so an export never replaces an earlier one.
fn unused(dir: &Path, name: &Path) -> PathBuf {
    let stem = name.file_stem().unwrap_or_default().to_string_lossy();
    let ext = name.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (1..)
        .map(|n| dir.join(if n == 1 { format!("{stem}{ext}") } else { format!("{stem} {n}{ext}") }))
        .find(|p| !p.exists())
        .unwrap()
}

async fn update(app: &AppHandle) -> Fallible<()> {
    let Some(update) = app.updater()?.check().await? else {
        app.dialog().message(format!("Version {} is the latest.", app.package_info().version)).title("Up to date").show(|_| ());
        return Ok(());
    };
    let yes = app
        .dialog()
        .message(format!("Version {} is available. You have {}. The app restarts after installing it.", update.version, update.current_version))
        .title("Update")
        .buttons(MessageDialogButtons::OkCancelCustom("Install and Restart".into(), "Later".into()))
        .blocking_show();
    if yes {
        update.download_and_install(|_, _| {}, || {}).await?;
        app.restart();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn exports_do_not_overwrite() {
        let dir = std::env::temp_dir().join(format!("akbun-sb-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let name = std::path::Path::new("내 영상.zip");
        std::fs::write(dir.join(name), "").unwrap();
        assert_eq!(super::unused(&dir, name), dir.join("내 영상 2.zip"));
        assert_eq!(super::unused(&dir, std::path::Path::new("b.md")), dir.join("b.md"));
    }
}
