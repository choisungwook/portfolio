//! Pure pieces of the desktop backend: where the scene and the outputs live,
//! the ffmpeg command line, and the file serving rules for scene://.

use std::path::{Component, Path, PathBuf};

/// Entry files looked for in a scene folder, in order. Keep in step with
/// SCENE_FILES in src/lib.js. video.html first: an edit folder from
/// akbun-edit-deck-motion also holds render.html, which is a still renderer.
pub const SCENE_FILES: [&str; 3] = ["video.html", "render.html", "index.html"];

pub fn scene_entry(dir: &Path) -> Option<PathBuf> {
    SCENE_FILES.iter().map(|f| dir.join(f)).find(|p| p.is_file())
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExportPaths {
    pub dir: PathBuf,
    pub video: PathBuf,
    pub srt: PathBuf,
    pub fcpxml: PathBuf,
}

/// `<scene>/export/<scene name>.{mp4,srt,fcpxml}`, overwritten on each export.
pub fn export_paths(scene_dir: &Path) -> ExportPaths {
    let dir = scene_dir.join("export");
    let base = scene_dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "video".into());
    ExportPaths {
        video: dir.join(format!("{base}.mp4")),
        srt: dir.join(format!("{base}.srt")),
        fcpxml: dir.join(format!("{base}.fcpxml")),
        dir,
    }
}

/// Raw rgba frames on stdin to H.264 yuv420p. Keep in step with
/// ffmpegArgs in src/lib.js, which the web server uses.
pub fn ffmpeg_args(fps: u32, width: u32, height: u32, out: &Path) -> Vec<String> {
    let mut v: Vec<String> = [
        "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    v.push(format!("{width}x{height}"));
    v.extend(["-r".into(), fps.to_string(), "-i".into(), "-".into()]);
    v.extend(
        ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
            .iter()
            .map(|s| s.to_string()),
    );
    v.push(out.to_string_lossy().into_owned());
    v
}

/// An app started from Finder does not get the login shell PATH, so the
/// Homebrew folders are checked as well.
pub fn find_ffmpeg(path_var: Option<&str>) -> Option<PathBuf> {
    let name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    let mut dirs: Vec<PathBuf> = path_var.map(|p| std::env::split_paths(p).collect()).unwrap_or_default();
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].iter().map(PathBuf::from));
    dirs.into_iter().map(|d| d.join(name)).find(|p| p.is_file())
}

/// "%EC%A4%84.png" -> "줄.png". Invalid escapes are kept as they are.
pub fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            let hex = |c: u8| (c as char).to_digit(16);
            if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A URL path under the scene folder, or None when it would leave it.
pub fn resolve_in(root: &Path, url_path: &str) -> Option<PathBuf> {
    let rel = percent_decode(url_path.trim_start_matches('/'));
    let rel = Path::new(&rel);
    if rel.components().any(|c| !matches!(c, Component::Normal(_))) {
        return None;
    }
    Some(root.join(rel))
}

pub fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("html") | Some("htm") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("svg") => "image/svg+xml",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        _ => "application/octet-stream",
    }
}

/// The bridge goes after everything else; the parser moves a trailing script
/// into the body, and the bridge reads window.akbunScene lazily.
pub fn inject_bridge(html: &str, bridge: &str) -> String {
    format!("{html}\n<script>{bridge}</script>\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn video_html_wins_over_render_html() {
        let dir = std::env::temp_dir().join(format!("edithtmlvideo-entry-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("render.html"), "").unwrap();
        assert_eq!(scene_entry(&dir), Some(dir.join("render.html")));
        std::fs::write(dir.join("video.html"), "").unwrap();
        assert_eq!(scene_entry(&dir), Some(dir.join("video.html")));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn export_paths_use_the_folder_name() {
        let p = export_paths(Path::new("/x/vllm"));
        assert_eq!(p.video, Path::new("/x/vllm/export/vllm.mp4"));
        assert_eq!(p.fcpxml, Path::new("/x/vllm/export/vllm.fcpxml"));
    }

    #[test]
    fn ffmpeg_reads_rgba_from_stdin() {
        let a = ffmpeg_args(30, 1920, 1080, Path::new("o.mp4"));
        let s = a.join(" ");
        assert!(s.contains("-f rawvideo -pix_fmt rgba -s 1920x1080 -r 30 -i -"));
        assert!(s.ends_with("-pix_fmt yuv420p -movflags +faststart o.mp4"));
    }

    #[test]
    fn resolve_in_stays_inside_the_folder() {
        let root = Path::new("/scene");
        assert_eq!(resolve_in(root, "/img/a%20b.png"), Some(PathBuf::from("/scene/img/a b.png")));
        assert_eq!(resolve_in(root, "/../secret"), None);
        assert_eq!(resolve_in(root, "/a/%2E%2E/%2E%2E/x"), None);
        assert_eq!(resolve_in(root, "/%2Fetc%2Fpasswd"), None);
    }

    #[test]
    fn percent_decode_handles_utf8_and_bad_escapes() {
        assert_eq!(percent_decode("%EC%A4%84.png"), "줄.png");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
        assert_eq!(percent_decode("%줄"), "%줄");
    }
}
