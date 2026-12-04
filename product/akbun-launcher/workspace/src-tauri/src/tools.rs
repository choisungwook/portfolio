//! File search, clipboard history, snippets and window snapping. The logic is
//! in launcher-core; this module owns the threads, state and OS calls.

use launcher_core::files::{Hit, Index};
use launcher_core::projects;
use launcher_core::providers::{self, Item};
use launcher_core::tools::{self, Rect, Snap, Snippet};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

// ---- File search ----------------------------------------------------------

const INDEX_DEPTH: usize = 12;
/// About 25 MB at most; a home directory past this is mostly build output.
const INDEX_CAP: usize = 300_000;
/// Where nothing watches the disk, the index is rebuilt only when the
/// launcher opens and it is older than this, so an idle launcher does no
/// disk work at all.
const INDEX_MAX_AGE: Duration = Duration::from_secs(10 * 60);
/// FSEvents and ReadDirectoryChangesW watch a whole tree with one handle.
/// inotify needs one watch per folder, past the default limit on a large
/// home, so Linux keeps the periodic rebuild.
const WATCH: bool = cfg!(any(target_os = "macos", windows));

#[derive(Default)]
pub struct Files {
    /// `building` lives under the same lock, so a change that arrives during
    /// a rebuild is queued and replayed on the new index instead of lost.
    index: RwLock<Indexed>,
    built: Mutex<Option<Instant>>,
    watcher: Mutex<Option<notify::RecommendedWatcher>>,
}

#[derive(Default)]
struct Indexed {
    index: Option<Index>,
    building: bool,
    /// Set when the watcher lost events. Kept here rather than by clearing
    /// `built`, because a rebuild finishing would overwrite that.
    rescan: bool,
    pending: Vec<PathBuf>,
}

/// Rebuilds the index on a background thread when there is none, when the
/// watcher lost events, or (without a watcher) when it is stale. Searches
/// keep using the old index until the new one is swapped in. Called only
/// when the launcher opens, so a login start never reads Desktop, Documents
/// or Downloads, each of which raises its own macOS privacy prompt.
pub fn refresh_files(app: &AppHandle) {
    let files = app.state::<Files>();
    let watching = files.watcher.lock().unwrap().is_some();
    let fresh = files.built.lock().unwrap().is_some_and(|t| watching || t.elapsed() < INDEX_MAX_AGE);
    {
        let mut state = files.index.write().unwrap();
        if (fresh && !state.rescan) || state.building {
            return;
        }
        state.building = true;
        // Lost events from here on set it again and survive this rebuild.
        state.rescan = false;
    }
    let root = app.path().home_dir().unwrap_or_default();
    // Started before the walk, so nothing that changes during it is missed.
    if WATCH && !watching {
        *files.watcher.lock().unwrap() = watch(app, &root);
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let mut index = Index::build(root, INDEX_DEPTH, INDEX_CAP);
        let files = app.state::<Files>();
        let mut state = files.index.write().unwrap();
        for path in std::mem::take(&mut state.pending) {
            index.apply(&path);
        }
        state.index = Some(index);
        state.building = false;
        *files.built.lock().unwrap() = Some(Instant::now());
    });
}

/// Applies every change under `root` to the index as it happens. A watcher
/// that reports lost events marks the index for a rebuild on the next open.
fn watch(app: &AppHandle, root: &Path) -> Option<notify::RecommendedWatcher> {
    use notify::Watcher;
    let app = app.clone();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        use notify::event::{EventKind, ModifyKind};
        let files = app.state::<Files>();
        let mut state = files.index.write().unwrap();
        let event = match event {
            Ok(e) if !e.need_rescan() => e,
            _ => {
                state.rescan = true;
                return;
            }
        };
        let contents_only = match event.kind {
            EventKind::Access(_) => return,
            EventKind::Modify(ModifyKind::Name(_)) => false,
            EventKind::Modify(_) => true,
            _ => false,
        };
        if state.building {
            state.pending.extend(event.paths);
        } else if let Some(index) = state.index.as_mut() {
            for path in &event.paths {
                if contents_only {
                    index.touch(path);
                } else {
                    index.apply(path);
                }
            }
        }
    })
    .ok()?;
    if let Err(e) = watcher.watch(root, notify::RecursiveMode::Recursive) {
        eprintln!("file watcher unavailable, index rebuilds every 10 minutes: {e}");
        return None;
    }
    Some(watcher)
}

/// Off the main thread, so a large index never stalls the window.
#[tauri::command(async)]
pub fn files_search(app: AppHandle, query: String) -> Vec<Hit> {
    let state = app.state::<Files>();
    let state = state.index.read().unwrap();
    state.index.as_ref().map(|i| i.search(&query, 6)).unwrap_or_default()
}

#[tauri::command]
pub fn file_open(app: AppHandle, path: String) -> Result<(), String> {
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn file_reveal(app: AppHandle, path: String) -> Result<(), String> {
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

// ---- Clipboard history ----------------------------------------------------

/// Kept in memory only: copied passwords and tokens must never reach disk.
#[derive(Default)]
pub struct Clipboard {
    history: Mutex<VecDeque<String>>,
    /// The last text seen, so clearing the history does not re-add whatever
    /// is still on the clipboard.
    last: Mutex<String>,
}

pub fn watch_clipboard(app: &AppHandle) {
    let app = app.clone();
    // ponytail: reads the text once a second. No OS offers a portable change
    // notification; macOS changeCount would avoid the read if this ever shows.
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        let Ok(text) = app.clipboard().read_text() else {
            continue;
        };
        let state = app.state::<Clipboard>();
        let mut last = state.last.lock().unwrap();
        if *last != text {
            *last = text.clone();
            if !concealed() {
                tools::remember(&mut state.history.lock().unwrap(), text);
            }
        }
    });
}

/// Password managers mark a copied secret so clipboard history tools skip it.
/// The clipboard plugin cannot see those markers, so each OS is asked directly.
#[cfg(target_os = "macos")]
fn concealed() -> bool {
    let Some(types) = objc2_app_kit::NSPasteboard::generalPasteboard().types() else {
        return false;
    };
    types.iter().any(|t| {
        let t = t.to_string();
        t == "org.nspasteboard.ConcealedType" || t == "org.nspasteboard.TransientType"
    })
}

#[cfg(target_os = "windows")]
fn concealed() -> bool {
    use windows_sys::Win32::System::DataExchange::{IsClipboardFormatAvailable, RegisterClipboardFormatW};
    let name: Vec<u16> = "ExcludeClipboardContentFromMonitorProcessing\0".encode_utf16().collect();
    unsafe { IsClipboardFormatAvailable(RegisterClipboardFormatW(name.as_ptr())) != 0 }
}

// ponytail: X11 and Wayland have a KDE-only password hint that arboard cannot
// read; Linux keeps every text until someone needs it.
#[cfg(target_os = "linux")]
fn concealed() -> bool {
    false
}

#[tauri::command]
pub fn clipboard_list(app: AppHandle) -> Vec<String> {
    app.state::<Clipboard>().history.lock().unwrap().iter().cloned().collect()
}

#[tauri::command]
pub fn clipboard_clear(app: AppHandle) {
    app.state::<Clipboard>().history.lock().unwrap().clear();
}

// ---- Snippets -------------------------------------------------------------

fn snippets_path(app: &AppHandle) -> tauri::Result<std::path::PathBuf> {
    Ok(app.path().app_config_dir()?.join("snippets.json"))
}

/// Read on every show, so an edit to the file applies without a restart.
#[tauri::command]
pub fn snippets_list(app: AppHandle) -> Result<Vec<Snippet>, String> {
    let path = snippets_path(&app).map_err(|e| e.to_string())?;
    if let Ok(text) = std::fs::read_to_string(&path) {
        return Ok(tools::parse_snippets(&text));
    }
    let snippets = tools::default_snippets();
    let text = serde_json::to_string_pretty(&snippets).map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(snippets)
}

#[tauri::command]
pub fn snippets_open(app: AppHandle) -> Result<(), String> {
    snippets_list(app.clone())?;
    let path = snippets_path(&app).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

// ---- Providers ------------------------------------------------------------

/// A provider that takes longer than this is killed and shows nothing, so a
/// stuck script never keeps the other rows from arriving.
const PROVIDER_TIMEOUT: Duration = Duration::from_secs(3);

fn providers_path(app: &AppHandle) -> tauri::Result<std::path::PathBuf> {
    Ok(app.path().app_config_dir()?.join("providers.json"))
}

/// Rows from the built-in VS Code provider and every provider in
/// providers.json. Run on every show, all providers at once, off the main
/// thread; the page shows apps first and adds these when they arrive.
#[tauri::command(async)]
pub fn items_list(app: AppHandle) -> Vec<Item> {
    let home = app.path().home_dir().unwrap_or_default();
    let list = providers_path(&app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|t| providers::parse_providers(&t))
        .unwrap_or_default();
    let mut items = vscode_projects(&app);
    std::thread::scope(|scope| {
        let runs: Vec<_> = list.iter().map(|p| scope.spawn(|| providers::run(p, &home, PROVIDER_TIMEOUT))).collect();
        for run in runs {
            items.extend(run.join().unwrap_or_default());
        }
    });
    items
}

/// Projects saved with the VS Code Project Manager extension. No file means
/// the extension is not used. Folders that no longer exist are left out,
/// since opening one only shows an error in VS Code. The vscode:// scheme is
/// registered by every VS Code install, so opening needs neither the `code`
/// command on PATH nor a per-OS launch.
// ponytail: honours only the default list location; the extension's
// projectManager.projectsLocation setting can move it.
fn vscode_projects(app: &AppHandle) -> Vec<Item> {
    let (Ok(config), Ok(home)) = (app.path().config_dir(), app.path().home_dir()) else {
        return Vec::new();
    };
    let text = std::fs::read_to_string(projects::projects_file(&config)).unwrap_or_default();
    projects::parse_projects(&text, &home)
        .into_iter()
        .filter(|p| std::path::Path::new(&p.path).is_dir())
        .filter_map(|p| {
            let url = url::Url::from_file_path(&p.path).ok()?;
            Some(Item {
                kind: "Project".into(),
                open: url.as_str().replacen("file://", "vscode://file", 1),
                sub: p.path,
                name: p.name,
            })
        })
        .collect()
}

/// URLs go to their registered app, anything else is a file or folder.
#[tauri::command]
pub fn item_open(app: AppHandle, open: String) -> Result<(), String> {
    let result = if open.contains("://") {
        app.opener().open_url(open, None::<&str>)
    } else {
        app.opener().open_path(open, None::<&str>)
    };
    result.map_err(|e| e.to_string())
}

/// Creates an empty providers.json the first time so there is a file to edit.
#[tauri::command]
pub fn providers_open(app: AppHandle) -> Result<(), String> {
    let path = providers_path(&app).map_err(|e| e.to_string())?;
    if !path.exists() {
        std::fs::write(&path, "[]\n").map_err(|e| e.to_string())?;
    }
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

// ---- Window snapping ------------------------------------------------------

/// Moves the window the user was in before opening the launcher. Async so the
/// short wait for focus to return happens off the main thread.
#[tauri::command(async)]
pub fn window_snap(app: AppHandle, window: WebviewWindow, action: String) -> Result<(), String> {
    let snap = Snap::from_id(&action).ok_or("unknown window action")?;
    // The launcher opens on the screen under the cursor, so that is the one.
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("no monitor")?;
    let area = monitor.work_area();
    let rect = snap.place(Rect {
        x: area.position.x,
        y: area.position.y,
        w: area.size.width as i32,
        h: area.size.height as i32,
    });
    crate::hide(&app);
    let result = apply(rect, monitor.scale_factor());
    if let Err(error) = &result {
        crate::update::notify(
            &app,
            tauri_plugin_dialog::MessageDialogKind::Error,
            "Cannot move the window",
            error,
        );
    }
    result
}

/// AppleScript through System Events, which needs the Accessibility permission
/// and works in points rather than pixels.
#[cfg(target_os = "macos")]
fn apply(r: Rect, scale: f64) -> Result<(), String> {
    let p = |v: i32| (v as f64 / scale).round() as i64;
    let script = format!(
        "delay 0.15\ntell application \"System Events\" to tell (first process whose frontmost is true)\n\
         set position of window 1 to {{{}, {}}}\nset size of window 1 to {{{}, {}}}\nend tell",
        p(r.x),
        p(r.y),
        p(r.w),
        p(r.h)
    );
    let out = std::process::Command::new("osascript")
        .args(["-e", &script])
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        return Ok(());
    }
    Err(format!(
        "{}\nAllow akbun-launcher in System Settings > Privacy & Security > Accessibility, and under Automation allow it to control System Events.",
        String::from_utf8_lossy(&out.stderr).trim()
    ))
}

#[cfg(target_os = "windows")]
fn apply(r: Rect, _scale: f64) -> Result<(), String> {
    win::snap(r)
}

/// wmctrl talks to the X11 window manager. Wayland lets no app move another
/// app's window, so this works on X11 sessions only.
#[cfg(target_os = "linux")]
fn apply(r: Rect, _scale: f64) -> Result<(), String> {
    std::thread::sleep(Duration::from_millis(150));
    let run = |args: &[&str]| {
        std::process::Command::new("wmctrl")
            .args(args)
            .status()
            .map_err(|_| "wmctrl is not installed. Install it to move windows (X11 only).".to_string())
    };
    run(&["-r", ":ACTIVE:", "-b", "remove,maximized_vert,maximized_horz"])?;
    let geometry = format!("0,{},{},{},{}", r.x, r.y, r.w, r.h);
    if run(&["-r", ":ACTIVE:", "-e", &geometry])?.success() {
        Ok(())
    } else {
        Err("wmctrl could not move the active window.".into())
    }
}

/// Windows has no "frontmost app" to ask once the launcher is up, so the
/// foreground window is recorded just before the launcher shows.
#[cfg(target_os = "windows")]
pub mod win {
    use super::Rect;
    use std::sync::atomic::{AtomicIsize, Ordering};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, SetForegroundWindow, SetWindowPos, ShowWindow, SWP_NOZORDER, SW_RESTORE,
    };

    static PREVIOUS: AtomicIsize = AtomicIsize::new(0);

    pub fn remember_foreground() {
        PREVIOUS.store(unsafe { GetForegroundWindow() } as isize, Ordering::SeqCst);
    }

    // ponytail: the rect includes the invisible resize border, so there is a
    // few-pixel gap at the edges. DwmGetWindowAttribute can correct it.
    pub fn snap(r: Rect) -> Result<(), String> {
        let hwnd = PREVIOUS.load(Ordering::SeqCst) as windows_sys::Win32::Foundation::HWND;
        if hwnd.is_null() {
            return Err("No window to move.".into());
        }
        unsafe {
            ShowWindow(hwnd, SW_RESTORE);
            if SetWindowPos(hwnd, std::ptr::null_mut(), r.x, r.y, r.w, r.h, SWP_NOZORDER) == 0 {
                return Err("The window refused to move.".into());
            }
            SetForegroundWindow(hwnd);
        }
        Ok(())
    }
}
