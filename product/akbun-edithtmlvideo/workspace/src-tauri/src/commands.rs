use edithtmlvideo_core::{export_paths, ffmpeg_args, find_ffmpeg, scene_entry, ExportPaths};
use serde::Serialize;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

#[derive(Default)]
pub struct AppState {
    /// The folder scene:// serves and the commands write into.
    pub project: Mutex<Option<PathBuf>>,
    job: Mutex<Option<Job>>,
}

/// One export at a time: ffmpeg reading raw rgba frames on stdin.
struct Job {
    child: Child,
    stdin: Option<ChildStdin>,
    stderr: Arc<Mutex<String>>,
    paths: ExportPaths,
    frame_bytes: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    dir: String,
    entry: String,
    entry_name: String,
    name: String,
    comments: serde_json::Value,
}

#[derive(Serialize)]
pub struct Outputs {
    video: String,
    srt: Option<String>,
    fcpxml: String,
}

fn s(p: &std::path::Path) -> String {
    p.to_string_lossy().into_owned()
}

fn project_dir(state: &AppState) -> Result<PathBuf, String> {
    state.project.lock().unwrap().clone().ok_or_else(|| "No folder is open.".into())
}

#[derive(Serialize)]
pub struct LaunchArgs {
    dir: Option<String>,
    export: bool,
    /// `--frame <seconds> --out <file.png>`: save one frame and quit.
    frame: Option<f64>,
    out: Option<String>,
    fps: Option<u32>,
}

fn flag_value(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
}

/// `akbun-edithtmlvideo [--export | --frame <t> --out <png>] <folder>`: open a
/// scene directly, and in either headless mode do the one job and quit, so
/// the CLI and the MCP server can render without anyone clicking.
#[tauri::command]
pub fn launch_args() -> LaunchArgs {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dir = args
        .iter()
        .find(|a| !a.starts_with('-') && std::path::Path::new(a).is_dir())
        .map(|a| std::fs::canonicalize(a).map(|p| s(&p)).unwrap_or_else(|_| a.clone()));
    LaunchArgs {
        dir,
        export: args.iter().any(|a| a == "--export"),
        frame: flag_value(&args, "--frame").and_then(|v| v.parse().ok()),
        out: flag_value(&args, "--out"),
        fps: flag_value(&args, "--fps").and_then(|v| v.parse().ok()),
    }
}

/// Writes the png of a --frame run. The path comes from the command line,
/// never from the page.
#[tauri::command]
pub fn save_snapshot(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("png must be sent as raw bytes".into()) };
    let args: Vec<String> = std::env::args().skip(1).collect();
    let out = flag_value(&args, "--out").ok_or("--out is missing")?;
    std::fs::write(&out, bytes).map_err(|e| e.to_string())?;
    Ok(out)
}

/// End of an --export run: the result line goes to stdout for the caller.
#[tauri::command]
pub fn finish_launch(app: AppHandle, ok: bool, message: String) {
    if ok { println!("{message}") } else { eprintln!("{message}") }
    // A Windows release build has no console, so stdout goes nowhere there;
    // the CLI names a file for the result instead.
    if let Ok(path) = std::env::var("AKBUN_EDITHTMLVIDEO_RESULT") {
        let _ = std::fs::write(path, &message);
    }
    app.exit(if ok { 0 } else { 1 });
}

#[tauri::command]
pub fn open_project(state: State<AppState>, dir: String) -> Result<Project, String> {
    let dir = PathBuf::from(dir);
    let entry = scene_entry(&dir).ok_or_else(|| format!("No video.html, render.html or index.html in {}", dir.display()))?;
    let comments = std::fs::read_to_string(dir.join("comments.json"))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_else(|| serde_json::json!([]));
    *state.project.lock().unwrap() = Some(dir.clone());
    Ok(Project {
        dir: s(&dir),
        entry_name: entry.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        entry: s(&entry),
        name: dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "video".into()),
        comments,
    })
}

#[tauri::command]
pub fn save_comments(state: State<AppState>, file: serde_json::Value) -> Result<(), String> {
    let dir = project_dir(&state)?;
    let text = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())? + "\n";
    std::fs::write(dir.join("comments.json"), text).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_start(state: State<AppState>, fps: u32, width: u32, height: u32) -> Result<Outputs, String> {
    let dir = project_dir(&state)?;
    let ffmpeg = find_ffmpeg(std::env::var("PATH").ok().as_deref())
        .ok_or("ffmpeg was not found. Install it (brew install ffmpeg, or winget install ffmpeg) and try again.")?;
    let paths = export_paths(&dir);
    std::fs::create_dir_all(&paths.dir).map_err(|e| e.to_string())?;

    let mut cmd = Command::new(ffmpeg);
    cmd.args(ffmpeg_args(fps, width, height, &paths.video))
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flash
    }
    let mut child = cmd.spawn().map_err(|e| format!("Could not start ffmpeg: {e}"))?;

    // Drain stderr on a thread so a chatty ffmpeg never blocks on a full pipe.
    let stderr = Arc::new(Mutex::new(String::new()));
    if let Some(mut pipe) = child.stderr.take() {
        let sink = stderr.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            while let Ok(n) = pipe.read(&mut buf) {
                if n == 0 {
                    break;
                }
                let mut s = sink.lock().unwrap();
                s.push_str(&String::from_utf8_lossy(&buf[..n]));
                if s.len() > 8000 {
                    let cut = s.len() - 4000;
                    let cut = (cut..s.len()).find(|&i| s.is_char_boundary(i)).unwrap_or(0);
                    s.drain(..cut);
                }
            }
        });
    }

    let out = Outputs { video: s(&paths.video), srt: Some(s(&paths.srt)), fcpxml: s(&paths.fcpxml) };
    let stdin = child.stdin.take();
    if let Some(mut old) = state.job.lock().unwrap().replace(Job {
        child,
        stdin,
        stderr,
        paths,
        frame_bytes: width as usize * height as usize * 4,
    }) {
        let _ = old.child.kill();
    }
    Ok(out)
}

/// The frame arrives as the raw invoke body, so 8 MB of rgba is not turned
/// into JSON. async keeps the blocking pipe write off the main thread.
#[tauri::command]
pub async fn export_frame(state: State<'_, AppState>, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("frame must be sent as raw bytes".into()) };
    // The pipe is taken out of the job for the write, so export_cancel can
    // still lock the job and kill ffmpeg while a write is blocked.
    let (mut stdin, stderr) = {
        let mut guard = state.job.lock().unwrap();
        let job = guard.as_mut().ok_or("No export in progress.")?;
        if bytes.len() != job.frame_bytes {
            return Err(format!("frame is {} bytes, expected {}", bytes.len(), job.frame_bytes));
        }
        (job.stdin.take().ok_or("ffmpeg input is closed")?, job.stderr.clone())
    };
    let result = stdin.write_all(bytes).map_err(|_| {
        let tail = stderr.lock().unwrap().trim().to_string();
        if tail.is_empty() { "ffmpeg stopped reading frames".to_string() } else { tail }
    });
    if let Some(job) = state.job.lock().unwrap().as_mut() {
        job.stdin = Some(stdin);
    }
    result
}

#[tauri::command]
pub async fn export_finish(state: State<'_, AppState>, srt: Option<String>, fcpxml: String) -> Result<Outputs, String> {
    let mut job = state.job.lock().unwrap().take().ok_or("No export in progress.")?;
    drop(job.stdin.take()); // EOF tells ffmpeg the last frame has arrived
    let status = job.child.wait().map_err(|e| e.to_string())?;
    if !status.success() {
        let tail = job.stderr.lock().unwrap().trim().to_string();
        return Err(if tail.is_empty() { format!("ffmpeg exited with {status}") } else { tail });
    }
    let p = &job.paths;
    match &srt {
        Some(text) => std::fs::write(&p.srt, text).map_err(|e| e.to_string())?,
        None => {
            let _ = std::fs::remove_file(&p.srt);
        }
    }
    std::fs::write(&p.fcpxml, fcpxml).map_err(|e| e.to_string())?;
    Ok(Outputs { video: s(&p.video), srt: srt.map(|_| s(&p.srt)), fcpxml: s(&p.fcpxml) })
}

#[tauri::command]
pub fn export_cancel(state: State<AppState>) {
    if let Some(mut job) = state.job.lock().unwrap().take() {
        let _ = job.child.kill();
        let _ = job.child.wait();
    }
}

#[tauri::command]
pub fn reveal(app: AppHandle, path: String) -> Result<(), String> {
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}
