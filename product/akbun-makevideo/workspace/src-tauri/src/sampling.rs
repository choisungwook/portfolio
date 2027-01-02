//! Still frames of a source for a client that has to see it, over CLI and MCP.
use crate::commands::{find_tool, AppState};
use base64::{engine::general_purpose::STANDARD, Engine};
use makevideo_edit::AssetKind;
use serde_json::{json, Value};
use std::fs;
use std::process::{Command as Process, Stdio};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub struct SamplingRuntime {
    busy: Arc<AtomicBool>,
}

struct SamplingGuard(Arc<AtomicBool>);
impl Drop for SamplingGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

fn fingerprint(asset: &makevideo_edit::Asset) -> Result<String, String> {
    let metadata = fs::metadata(&asset.path).map_err(|e| e.to_string())?;
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|time| time.as_nanos().to_string())
        .unwrap_or_default();
    Ok(format!("{}:{}:{}", asset.id, metadata.len(), modified))
}

/// Templates and picture notes saved by versions before 0.57, still readable.
fn library_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("editing-library");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("library.json"))
}

pub fn load_library(app: AppHandle) -> Result<Value, String> {
    let path = library_path(&app)?;
    if !path.exists() {
        return Ok(json!({"templates": [], "analyses": []}));
    }
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

pub async fn sample_asset(
    app: AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, SamplingRuntime>,
    asset_id: String,
    start_ms: u64,
    end_ms: u64,
) -> Result<Value, String> {
    let asset = state
        .document
        .lock()
        .unwrap()
        .project()
        .assets
        .iter()
        .find(|a| a.id == asset_id)
        .cloned()
        .ok_or("Select an imported asset.")?;
    if !matches!(asset.kind, AssetKind::Video | AssetKind::Image) {
        return Err("Select a video or image.".into());
    }
    if matches!(asset.kind, AssetKind::Video)
        && (start_ms >= end_ms || end_ms > asset.duration_ms || end_ms - start_ms > 60_000)
    {
        return Err("Choose a source interval of up to 60 seconds.".into());
    }
    let configured = state.settings.lock().unwrap().ffmpeg_dir.clone();
    let ffmpeg =
        find_tool(&app, "ffmpeg", &configured).ok_or("ffmpeg is required to analyze B-roll.")?;
    if runtime.busy.swap(true, Ordering::SeqCst) {
        return Err("Frame sampling is already running.".into());
    }
    let guard = SamplingGuard(runtime.busy.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let source_fingerprint = fingerprint(&asset)?;
        let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let count = if matches!(asset.kind, AssetKind::Image) { 1 } else { 8 };
        let mut frames = Vec::new();
        for index in 0..count {
            let time = start_ms + (end_ms.saturating_sub(start_ms) * index / count);
            let output = temp.path().join(format!("frame-{index}.jpg"));
            let mut child = Process::new(&ffmpeg).args(["-nostdin", "-v", "error", "-ss", &format!("{:.3}", time as f64 / 1000.0), "-i", &asset.path, "-frames:v", "1", "-vf", "scale=640:640:force_original_aspect_ratio=decrease", "-q:v", "4", "-y"]).arg(&output).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
            let started = Instant::now();
            loop {
                match child.try_wait() {
                    Ok(Some(status)) if status.success() => break,
                    Ok(Some(_)) => return Err("Cannot decode this asset with ffmpeg.".into()),
                    Err(error) => { let _ = child.kill(); let _ = child.wait(); return Err(error.to_string()); }
                    _ => {}
                }
                if started.elapsed() > Duration::from_secs(10) {
                    let _ = child.kill(); let _ = child.wait();
                    return Err("Frame extraction timed out. Choose a shorter interval.".into());
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            let bytes = fs::read(&output).map_err(|e| e.to_string())?;
            frames.push(json!({"timeMs": time, "url": format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes))}));
        }
        if fingerprint(&asset)? != source_fingerprint { return Err("The source file changed during sampling. Analyze it again.".into()); }
        Ok(json!({"assetId": asset.id, "fingerprint": source_fingerprint, "startMs": start_ms, "endMs": end_ms, "frames": frames}))
    }).await.map_err(|e| e.to_string())?
}
