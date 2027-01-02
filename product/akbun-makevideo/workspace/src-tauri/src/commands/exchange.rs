use super::*;
use makevideo_render::fcpxml;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedTimeline {
    pub path: String,
    /// The captions, one SubRip file per subtitle track, next to the timeline.
    pub subtitles: Vec<String>,
    pub left_out: Vec<String>,
}

/// The open timeline for another editor. Captions go in files of their own
/// because that is what editors import as a subtitle track.
pub(crate) fn write_timeline(
    app: &AppHandle,
    path: &Path,
    may_replace: bool,
) -> Result<ExportedTimeline, String> {
    if !path.is_absolute() || path.extension().is_none_or(|ext| ext != "fcpxml") {
        return Err("Use an absolute path that ends in .fcpxml".into());
    }
    let state = app.state::<AppState>();
    let project = state.document.lock().unwrap().project().clone();
    if project.tracks.iter().all(|track| track.clips.is_empty() && track.visual_items.is_empty()) {
        return Err("The timeline is empty.".into());
    }
    let configured = state.settings.lock().unwrap().ffmpeg_dir.clone();
    let mut starts = fcpxml::Starts::new();
    if let Some(ffprobe) = find_tool(app, "ffprobe", &configured) {
        for asset in project.assets.iter().filter(|asset| asset.kind != AssetKind::Image) {
            let found = Command::new(&ffprobe).args(probe::start_args(&asset.path)).output();
            if let Some(start) = found.ok().and_then(|out| probe::parse_start(&String::from_utf8_lossy(&out.stdout))) {
                starts.insert(asset.id.clone(), start);
            }
        }
    }
    let exported = fcpxml::export(&project, &starts);
    let failed = |path: &Path, error| format!("cannot write {}: {error}", path.display());
    let write_new = |path: &Path, text: &str| {
        std::fs::File::create_new(path)
            .and_then(|mut file| std::io::Write::write_all(&mut file, text.as_bytes()))
            .map_err(|error| failed(path, error))
    };
    if may_replace {
        std::fs::write(path, &exported.xml).map_err(|error| failed(path, error))?;
    } else {
        write_new(path, &exported.xml)?;
    }
    let mut subtitles = Vec::new();
    for (index, track) in project.tracks_of(TrackKind::Subtitle).enumerate() {
        let text = srt_of_track(&project, &track.id)?;
        if text.is_empty() {
            continue;
        }
        let wanted = path.with_extension(format!("S{}.srt", index + 1));
        // Only the timeline's own name was agreed to, so nothing else is replaced.
        let wanted = crate::queue::free_path(&wanted, |path| path.symlink_metadata().is_ok());
        write_new(&wanted, &text)?;
        subtitles.push(wanted.to_string_lossy().into_owned());
    }
    Ok(ExportedTimeline {
        path: path.to_string_lossy().into_owned(),
        subtitles,
        left_out: exported.left_out,
    })
}

/// Async so that looking at every file stays off the main thread. The save
/// dialog has already asked about replacing the file.
#[tauri::command]
pub async fn export_timeline(app: AppHandle, path: String) -> Result<ExportedTimeline, String> {
    write_timeline(&app, Path::new(&path), true)
}
