use std::fs::{self, File};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::sync::{Arc, Mutex};

pub struct OutputReservation {
    path: String,
    _lock: File,
}

impl OutputReservation {
    pub fn acquire(directory: &Path, path: String) -> Result<Self, String> {
        let target = Path::new(&path);
        let parent = target.parent().ok_or("Missing output directory")?;
        let name = target.file_name().ok_or("Missing output filename")?;
        let mut key = DefaultHasher::new();
        parent
            .canonicalize()
            .map_err(|e| e.to_string())?
            .hash(&mut key);
        name.to_string_lossy().to_lowercase().hash(&mut key);
        fs::create_dir_all(directory).map_err(|e| e.to_string())?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(directory.join(format!("{:016x}.lock", key.finish())))
            .map_err(|e| e.to_string())?;
        lock.try_lock()
            .map_err(|e| format!("Cannot reserve output for this session: {e}"))?;
        Ok(Self { path, _lock: lock })
    }

    pub fn path(&self) -> &str {
        &self.path
    }
}

/// Whether writing to `output` would replace a file the project still reads.
/// ffmpeg truncates its output before it finishes reading the inputs, so that
/// render fails and takes the footage with it.
pub fn overwrites_source(project: &crate::Project, output: &str) -> bool {
    let Ok(output) = Path::new(output).canonicalize() else {
        return false; // nothing there to overwrite
    };
    project
        .assets
        .iter()
        .any(|asset| Path::new(&asset.path).canonicalize().is_ok_and(|path| path == output))
}

#[derive(Clone, Default)]
pub struct RenderSlot(Arc<Mutex<Option<String>>>);

pub struct RenderJob(RenderSlot);

impl RenderSlot {
    pub fn path(&self) -> Option<String> {
        self.0.lock().unwrap().clone()
    }

    pub fn begin(&self, output: &str) -> Result<RenderJob, String> {
        let mut active = self.0.lock().unwrap();
        if active.is_some() {
            return Err("a render is already running".into());
        }
        *active = Some(output.to_owned());
        Ok(RenderJob(self.clone()))
    }

    fn release(&self) {
        *self.0.lock().unwrap() = None;
    }
}

impl Drop for RenderJob {
    fn drop(&mut self) {
        self.0.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_sessions_cannot_write_the_same_output() {
        let dir = std::env::temp_dir().join(format!("render-lock-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let reserve =
            |name: &str| OutputReservation::acquire(&dir, dir.join(name).display().to_string());
        let first = reserve("clip.mp4").unwrap();
        assert!(reserve("CLIP.mp4").is_err());
        assert!(reserve("another.mp4").is_ok());
        drop(first);
        assert!(reserve("clip.mp4").is_ok());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reservation_spans_preparation_and_worker_and_releases_on_error() {
        let slot = RenderSlot::default();
        let job = slot.begin("first.mp4").unwrap();
        assert!(slot.clone().begin("second.mp4").is_err());
        assert_eq!(slot.path().as_deref(), Some("first.mp4"));
        std::thread::spawn(move || drop(job)).join().unwrap();
        assert!(slot.path().is_none());
        let prepare = || -> Result<(), String> {
            let _job = slot.begin("second.mp4")?;
            Err("missing source".into())
        };
        assert!(prepare().is_err());
        assert!(slot.begin("retry.mp4").is_ok());
    }

    #[test]
    fn a_render_may_not_replace_its_own_footage() {
        let dir = std::env::temp_dir().join(format!("render-source-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let source = dir.join("clip.mp4");
        fs::write(&source, b"footage").unwrap();
        let mut project = crate::Project::new(crate::ProjectSettings::default());
        let asset = serde_json::json!({ "id": "a1", "path": source, "kind": "video" });
        project.assets.push(serde_json::from_value(asset).unwrap());
        assert!(overwrites_source(&project, &dir.join(".").join("clip.mp4").display().to_string()));
        assert!(!overwrites_source(&project, &dir.join("new.mp4").display().to_string()));
        fs::remove_dir_all(dir).unwrap();
    }
}
