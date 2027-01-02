//! Renders waiting their turn.
//!
//! A job keeps the edit as it was when it was added, so the timeline can be
//! changed or switched while earlier jobs run. The queue lives as long as the
//! app does; nothing is written to disk until a job renders.

use crate::commands::{self, AppState};
use makevideo_edit::{FrameRange, Project};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Listener, Manager};

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum JobState {
    Queued,
    Rendering,
    Done,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: u64,
    pub path: String,
    pub preset: String,
    pub quality: String,
    pub range: Option<FrameRange>,
    pub timeline: String,
    pub state: JobState,
    pub percent: u8,
    pub message: String,
    /// Fonts the job asks for and this machine does not have.
    pub missing_fonts: Vec<String>,
    #[serde(skip)]
    snapshot: (Project, u64),
}

#[derive(Default)]
struct Jobs {
    list: Vec<Job>,
    last_id: u64,
    /// Whether the next queued job starts when the current one ends.
    running: bool,
}

#[derive(Default)]
pub struct RenderQueue(Mutex<Jobs>);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobRequest {
    pub path: String,
    pub preset: String,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub range: Option<FrameRange>,
}

/// `cut.mp4`, or `cut-2.mp4` when that is taken by a file or an earlier job.
/// Nobody is asked about overwriting, so nothing is ever overwritten.
pub(crate) fn free_path(wanted: &Path, taken: impl Fn(&Path) -> bool) -> PathBuf {
    let stem = wanted.file_stem().unwrap_or_default().to_string_lossy();
    let kind = wanted.extension().unwrap_or_default().to_string_lossy();
    (1..)
        .map(|number| match number {
            1 => wanted.to_path_buf(),
            _ => wanted.with_file_name(format!("{stem}-{number}.{kind}")),
        })
        .find(|path| !taken(path))
        .expect("some number is free")
}

fn exists(path: &Path) -> bool {
    path.symlink_metadata().is_ok()
}

/// Hold a file name nothing uses yet. A file can appear between adding a job
/// and its turn, so the name is checked again once other sessions are kept out.
fn claim(app: &AppHandle, wanted: &str) -> Result<makevideo_render::job::OutputReservation, String> {
    loop {
        let path = free_path(Path::new(wanted), exists);
        let output = commands::reserve_output(app, path.to_string_lossy().into_owned())?;
        if !exists(&path) {
            return Ok(output);
        }
    }
}

pub fn setup(app: &AppHandle) {
    app.manage(RenderQueue::default());
    let handle = app.clone();
    app.listen("render:progress", move |event| {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(event.payload()) else {
            return;
        };
        let total = value["totalMs"].as_u64().unwrap_or(0).max(1);
        let percent = (value["positionMs"].as_u64().unwrap_or(0) * 100 / total).min(100) as u8;
        let queue = handle.state::<RenderQueue>();
        let mut jobs = queue.0.lock().unwrap();
        if let Some(job) = jobs.list.iter_mut().find(|job| job.state == JobState::Rendering) {
            job.percent = percent;
        }
    });
    let handle = app.clone();
    app.listen("render:done", move |event| {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(event.payload()) else {
            return;
        };
        let queue = handle.state::<RenderQueue>();
        let mut jobs = queue.0.lock().unwrap();
        if let Some(job) = jobs.list.iter_mut().find(|job| {
            job.state == JobState::Rendering && value["path"] == job.path.as_str()
        }) {
            job.state = if value["ok"] == true {
                job.percent = 100;
                JobState::Done
            } else if value["cancelled"] == true {
                JobState::Cancelled
            } else {
                JobState::Failed
            };
            job.message = value["message"].as_str().unwrap_or_default().into();
            let cancelled = job.state == JobState::Cancelled;
            if job.state != JobState::Done {
                // `claim` made sure the name was free, so this is our own half a file.
                let _ = std::fs::remove_file(&job.path);
            }
            if cancelled {
                jobs.running = false;
            }
        }
        drop(jobs);
        advance(&handle);
    });
}

/// Start the next queued job if the queue is running and nothing renders.
fn advance(app: &AppHandle) {
    loop {
        let next = {
            let queue = app.state::<RenderQueue>();
            let mut jobs = queue.0.lock().unwrap();
            let busy = jobs.list.iter().any(|job| job.state == JobState::Rendering);
            let running = jobs.running;
            let next = jobs
                .list
                .iter_mut()
                .find(|job| running && !busy && job.state == JobState::Queued);
            match next {
                Some(job) => {
                    job.state = JobState::Rendering;
                    Some(job.clone())
                }
                None => {
                    jobs.running = running && busy;
                    None
                }
            }
        };
        let _ = app.emit("render:queue", list(app));
        let Some(job) = next else { return };
        let started = commands::parse_preset(&job.preset, Some(&job.quality)).and_then(|preset| {
            let output = claim(app, &job.path)?;
            let queue = app.state::<RenderQueue>();
            if let Some(entry) = queue.0.lock().unwrap().list.iter_mut().find(|entry| entry.id == job.id) {
                entry.path = output.path().to_string();
            }
            commands::render_snapshot(
                app.clone(),
                app.state(),
                app.state(),
                output,
                preset,
                job.snapshot,
                job.range,
            )
        });
        let Err(error) = started else { return };
        // Something else holding the editor is no fault of the job, which waits:
        // for the other render to end, or for a person once an AI edit is over.
        let rendering = app.state::<AppState>().render_slot.path().is_some();
        let editing = crate::ai_edit::ensure_editable(&app.state()).is_err();
        let queue = app.state::<RenderQueue>();
        let mut jobs = queue.0.lock().unwrap();
        if editing {
            jobs.running = false;
        }
        if let Some(entry) = jobs.list.iter_mut().find(|entry| entry.id == job.id) {
            // One broken job does not hold up the ones behind it.
            entry.state = if rendering || editing { JobState::Queued } else { JobState::Failed };
            entry.message = error;
        }
        if rendering || editing {
            drop(jobs);
            let _ = app.emit("render:queue", list(app));
            return;
        }
    }
}

pub fn running(app: &AppHandle) -> bool {
    app.state::<RenderQueue>().0.lock().unwrap().running
}

pub fn list(app: &AppHandle) -> Vec<Job> {
    app.state::<RenderQueue>().0.lock().unwrap().list.clone()
}

/// Add the edit as it stands. `check` sees the document under the same lock
/// that copies it, so a stale request cannot slip in between.
pub fn add(
    app: &AppHandle,
    request: JobRequest,
    check: impl FnOnce(&makevideo_edit::Document) -> Result<(), String>,
) -> Result<Job, String> {
    let quality = request.quality.unwrap_or_else(|| "medium".into());
    commands::parse_preset(&request.preset, Some(&quality))?;
    let wanted = PathBuf::from(&request.path);
    if !wanted.is_absolute() || wanted.extension().is_none_or(|ext| ext != "mp4") {
        return Err("Use an absolute path that ends in .mp4".into());
    }
    if !wanted.parent().is_some_and(Path::is_dir) {
        return Err("That folder does not exist.".into());
    }
    let snapshot = {
        let state = app.state::<AppState>();
        let document = state.document.lock().unwrap();
        check(&document)?;
        (document.project().clone(), document.revision())
    };
    if snapshot.0.duration_frames() <= 0 {
        return Err("The timeline is empty.".into());
    }
    if let Some(range) = request.range {
        snapshot.0.section(range)?;
    }
    let missing_fonts = makevideo_compositor::text::missing_fonts(&snapshot.0);
    let job = {
        let queue = app.state::<RenderQueue>();
        let mut jobs = queue.0.lock().unwrap();
        let path = free_path(&wanted, |path| {
            // Most Mac volumes take Cut.mp4 and cut.mp4 for the same file.
            let name = path.to_string_lossy().to_lowercase();
            exists(path)
                || jobs.list.iter().any(|job| {
                    matches!(job.state, JobState::Queued | JobState::Rendering)
                        && job.path.to_lowercase() == name
                })
        });
        jobs.last_id += 1;
        let job = Job {
            id: jobs.last_id,
            path: path.to_string_lossy().into_owned(),
            preset: request.preset,
            quality,
            range: request.range,
            timeline: snapshot.0.timeline_name.clone(),
            state: JobState::Queued,
            percent: 0,
            message: String::new(),
            missing_fonts,
            snapshot,
        };
        jobs.list.push(job.clone());
        job
    };
    let _ = app.emit("render:queue", list(app));
    Ok(job)
}

pub fn remove(app: &AppHandle, id: u64) -> Result<(), String> {
    {
        let queue = app.state::<RenderQueue>();
        let mut jobs = queue.0.lock().unwrap();
        let index = jobs
            .list
            .iter()
            .position(|job| job.id == id)
            .ok_or("That render is not in the queue")?;
        if jobs.list[index].state == JobState::Rendering {
            return Err("Cancel the render before removing it.".into());
        }
        jobs.list.remove(index);
    }
    let _ = app.emit("render:queue", list(app));
    Ok(())
}

pub fn start(app: &AppHandle) -> Result<(), String> {
    if app.state::<AppState>().render_slot.path().is_some() {
        return Err("A render is already running.".into());
    }
    crate::ai_edit::ensure_editable(&app.state())?;
    {
        let queue = app.state::<RenderQueue>();
        let mut jobs = queue.0.lock().unwrap();
        if !jobs.list.iter().any(|job| job.state == JobState::Queued) {
            return Err("No render is waiting in the queue.".into());
        }
        jobs.running = true;
    }
    advance(app);
    Ok(())
}

#[tauri::command]
pub fn render_queue(app: AppHandle) -> Vec<Job> {
    list(&app)
}

#[tauri::command]
pub async fn queue_render(app: AppHandle, job: JobRequest, revision: u64) -> Result<Job, String> {
    add(&app, job, |document| {
        if document.revision() != revision {
            return Err("The timeline changed. Check it and add the render again.".into());
        }
        Ok(())
    })
}

#[tauri::command]
pub fn queue_remove(app: AppHandle, id: u64) -> Result<(), String> {
    remove(&app, id)
}

/// Async so that preparing a render (fonts, overlays) stays off the main thread.
#[tauri::command]
pub async fn queue_start(app: AppHandle) -> Result<(), String> {
    start(&app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_taken_name_gets_a_number_instead_of_being_overwritten() {
        let taken = ["/v/cut.mp4", "/v/cut-2.mp4"];
        let is_taken = |path: &Path| taken.iter().any(|name| Path::new(name) == path);
        assert_eq!(free_path(Path::new("/v/cut.mp4"), is_taken), Path::new("/v/cut-3.mp4"));
        assert_eq!(free_path(Path::new("/v/new.mp4"), is_taken), Path::new("/v/new.mp4"));
    }
}
