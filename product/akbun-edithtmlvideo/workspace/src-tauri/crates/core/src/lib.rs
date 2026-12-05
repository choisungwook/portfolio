//! Pure pieces of the desktop backend: which files of a shot folder are
//! shots, which the page may write, where the outputs go, the ffmpeg command
//! line, and the file serving rules for scene://.

use std::path::{Component, Path, PathBuf};

/// `s01.html`, `s03b.html`, `s12-intro.html`. Keep in step with SHOT_RE in src/lib.js.
pub fn is_shot_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let Some(stem) = lower.strip_suffix(".html") else { return false };
    let mut chars = stem.chars();
    chars.next() == Some('s')
        && chars.next().is_some_and(|c| c.is_ascii_digit())
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Files the page may write or trash: shots, the order and the comments.
/// Keep in step with WRITABLE_RE in src/lib.js.
pub fn is_writable_name(name: &str) -> bool {
    is_shot_name(name) || name.eq_ignore_ascii_case("shots.json") || name.eq_ignore_ascii_case("comments.json")
}

/// Shot file names in the folder, by name. The page applies shots.json.
pub fn list_shots(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .map(|it| it.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).collect())
        .unwrap_or_default();
    names.retain(|n| is_shot_name(n) && dir.join(n).is_file());
    names.sort();
    names
}

/// The video is named after the folder, or after its parent when the folder
/// is the usual `fig/` of an episode. Keep in step with exportName in src/lib.js.
pub fn export_name(dir: &Path) -> String {
    let base = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "video".into());
    if base.eq_ignore_ascii_case("fig") {
        if let Some(parent) = dir.parent().and_then(|p| p.file_name()) {
            return parent.to_string_lossy().into_owned();
        }
    }
    base
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExportPaths {
    pub dir: PathBuf,
    pub video: PathBuf,
    pub srt: PathBuf,
    pub fcpxml: PathBuf,
}

/// `<folder>/export/<export_name>.{mp4,srt,fcpxml}`, overwritten on each export.
pub fn export_paths(shot_dir: &Path) -> ExportPaths {
    let dir = shot_dir.join("export");
    let base = export_name(shot_dir);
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
/// into the body, and it runs after the shot has registered FIG.shot.
pub fn inject_bridge(html: &str, bridge: &str) -> String {
    format!("{html}\n<script>{bridge}</script>\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shot_and_writable_names() {
        for ok in ["s01.html", "S3b.HTML", "s12-intro.html"] {
            assert!(is_shot_name(ok), "{ok}");
        }
        for bad in ["index.html", "s.html", "sa1.html", "s01.htm", "../s01.html", "s01/x.html", "figure.js"] {
            assert!(!is_shot_name(bad), "{bad}");
        }
        assert!(is_writable_name("comments.json") && is_writable_name("shots.json") && !is_writable_name("figure.js"));
    }

    #[test]
    fn list_shots_skips_other_files() {
        let dir = std::env::temp_dir().join(format!("edithtmlvideo-shots-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for f in ["s03.html", "s01.html", "figure.js", "notes.html"] {
            std::fs::write(dir.join(f), "").unwrap();
        }
        assert_eq!(list_shots(&dir), vec!["s01.html", "s03.html"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn export_paths_use_the_episode_for_fig() {
        let p = export_paths(Path::new("/x/vllm"));
        assert_eq!(p.video, Path::new("/x/vllm/export/vllm.mp4"));
        let p = export_paths(Path::new("/m/2026-12-05-aws/fig"));
        assert_eq!(p.fcpxml, Path::new("/m/2026-12-05-aws/fig/export/2026-12-05-aws.fcpxml"));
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
