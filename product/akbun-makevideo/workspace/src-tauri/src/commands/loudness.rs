//! Loudness levelling: run the meter over one clip and hand back its gain.
//!
//! The measuring and the arithmetic are in `makevideo_render::loudness`; this
//! is only the part that needs the app — the document to read the clip from
//! and a process to run. Applying the answer is an ordinary edit the page
//! sends, so levelling is one undo step like any other.

use super::*;
use makevideo_render::{loudness, RationalTime};

/// The multiplier that levels a clip's sound, measured over the span of the
/// source the clip uses.
#[tauri::command]
pub async fn measure_clip_loudness(
    app: AppHandle,
    state: State<'_, AppState>,
    clip_id: String,
) -> Result<f32, String> {
    let settings = state.settings.lock().unwrap().clone();
    let program = find_tool(&app, "ffmpeg", &settings.ffmpeg_dir)
        .ok_or("ffmpeg is required to measure loudness")?;
    let project = state.document.lock().unwrap().project().clone();
    let clip = project
        .clip(&clip_id)
        .ok_or("that clip is not on the timeline")?;
    let asset = project
        .asset(&clip.asset_id)
        .ok_or("that clip's media is not in this project")?;
    let rate = project.rate();
    let args = loudness::measure_args(
        &asset.path,
        RationalTime::new(clip.in_point, rate),
        RationalTime::new(clip.out_point - clip.in_point, rate),
        clip.denoise,
    );
    blocking(move || {
        let output = Command::new(program)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .output()
            .map_err(|error| format!("cannot start ffmpeg: {error}"))?;
        let log = String::from_utf8_lossy(&output.stderr);
        let measured = loudness::parse_summary(&log)?;
        loudness::gain_for(measured, makevideo_edit::MAX_CLIP_GAIN)
    })
    .await?
}
