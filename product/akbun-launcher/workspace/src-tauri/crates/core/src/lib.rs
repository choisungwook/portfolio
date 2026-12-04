//! App discovery and settings. Every platform's scanner is compiled everywhere
//! so the Linux CI job tests all three; the app crate picks one with cfg.

pub mod files;
pub mod projects;
pub mod providers;
pub mod tools;

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct App {
    pub name: String,
    pub path: String,
}

/// Collects files with extension `ext`, descending at most `depth` directories.
/// A match is never descended into, which keeps the helper apps inside a macOS
/// .app bundle out of the list.
fn walk(dir: &Path, ext: &str, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for path in entries.flatten().map(|e| e.path()) {
        if path.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext)) {
            out.push(path);
        } else if depth > 0 && path.is_dir() {
            walk(&path, ext, depth - 1, out);
        }
    }
}

/// Uninstallers live next to the apps in the Windows Start Menu and are never
/// what a launcher search is looking for.
fn wanted(name: &str) -> bool {
    !name.to_lowercase().contains("uninstall")
}

/// Drops later duplicates by name, so the first directory passed wins, then
/// sorts by name.
fn finish(apps: impl IntoIterator<Item = App>) -> Vec<App> {
    let mut seen = HashSet::new();
    let mut out: Vec<App> = apps
        .into_iter()
        .filter(|a| wanted(&a.name) && seen.insert(a.name.to_lowercase()))
        .collect();
    out.sort_by_key(|a| a.name.to_lowercase());
    out
}

/// macOS `.app` bundles and Windows `.lnk` shortcuts: the file name is the app name.
pub fn scan_files(dirs: &[PathBuf], ext: &str, depth: usize) -> Vec<App> {
    let mut paths = Vec::new();
    for dir in dirs {
        walk(dir, ext, depth, &mut paths);
    }
    finish(paths.into_iter().filter_map(|p| {
        Some(App {
            name: p.file_stem()?.to_string_lossy().into_owned(),
            path: p.to_string_lossy().into_owned(),
        })
    }))
}

/// Linux `.desktop` files. Pass user directories first so they override system ones.
pub fn scan_desktop_entries(dirs: &[PathBuf]) -> Vec<App> {
    let mut paths = Vec::new();
    for dir in dirs {
        walk(dir, "desktop", 3, &mut paths);
    }
    finish(paths.into_iter().filter_map(|p| {
        let entry = parse_desktop_entry(&fs::read_to_string(&p).ok()?)?;
        Some(App {
            name: entry.name,
            path: p.to_string_lossy().into_owned(),
        })
    }))
}

#[derive(Debug, PartialEq)]
pub struct DesktopEntry {
    pub name: String,
    pub exec: String,
}

/// Reads only the `[Desktop Entry]` group. Entries that are hidden or are not
/// applications return None.
pub fn parse_desktop_entry(text: &str) -> Option<DesktopEntry> {
    let (mut name, mut exec, mut in_main) = (None, None, false);
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') {
            in_main = line == "[Desktop Entry]";
            continue;
        }
        let Some((key, value)) = line.split_once('=').filter(|_| in_main) else {
            continue;
        };
        match (key.trim(), value.trim()) {
            ("Name", v) => name = Some(v.to_string()),
            ("Exec", v) => exec = Some(clean_exec(v)),
            ("Type", v) if v != "Application" => return None,
            ("NoDisplay" | "Hidden", "true") => return None,
            _ => {}
        }
    }
    Some(DesktopEntry {
        name: name?,
        exec: exec?,
    })
}

/// Strips the field codes (%f, %U, ...) a launcher fills with files it was
/// given. It is given none, so they become nothing; `%%` is a literal percent.
pub fn clean_exec(exec: &str) -> String {
    let mut out = String::new();
    let mut chars = exec.chars();
    while let Some(c) = chars.next() {
        if c != '%' {
            out.push(c);
        } else if chars.next() == Some('%') {
            out.push('%');
        }
    }
    out.trim().to_string()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub shortcut: String,
}

impl Default for Settings {
    fn default() -> Self {
        // Cmd+Space is what macOS users already press; Alt+Space is free on
        // Windows and most Linux desktops.
        let shortcut = if cfg!(target_os = "macos") {
            "Cmd+Space"
        } else {
            "Alt+Space"
        };
        Settings {
            shortcut: shortcut.into(),
        }
    }
}

/// A broken file falls back to the defaults rather than stopping the app.
pub fn parse_settings(text: &str) -> Settings {
    serde_json::from_str(text).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_entry_reads_main_group_only() {
        let text = "[Desktop Entry]\nType=Application\nName=Firefox\nExec=firefox %u\n\n[Desktop Action new]\nName=New Window\nExec=firefox --new-window\n";
        let entry = parse_desktop_entry(text).unwrap();
        assert_eq!(entry.name, "Firefox");
        assert_eq!(entry.exec, "firefox");
    }

    #[test]
    fn desktop_entry_skips_hidden_and_links() {
        assert!(parse_desktop_entry("[Desktop Entry]\nName=a\nExec=a\nNoDisplay=true").is_none());
        assert!(parse_desktop_entry("[Desktop Entry]\nName=a\nExec=a\nType=Link").is_none());
        assert!(parse_desktop_entry("[Desktop Entry]\nName=a").is_none());
    }

    #[test]
    fn exec_field_codes_are_removed() {
        assert_eq!(clean_exec("code --new %F"), "code --new");
        assert_eq!(clean_exec("printf 100%% %i"), "printf 100%");
    }

    #[test]
    fn scan_skips_bundle_contents_and_dedupes() {
        let root = std::env::temp_dir().join(format!("launcher-core-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for dir in [
            "a/Safari.app/Contents/Helper.app",
            "a/Utilities/Terminal.app",
            "a/Uninstall Foo.app",
            "b/safari.app",
        ] {
            fs::create_dir_all(root.join(dir)).unwrap();
        }
        let apps = scan_files(&[root.join("a"), root.join("b")], "app", 2);
        let names: Vec<_> = apps.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["Safari", "Terminal"]);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn settings_fall_back_to_defaults() {
        assert_eq!(parse_settings("not json"), Settings::default());
        assert_eq!(parse_settings("{}"), Settings::default());
        assert_eq!(parse_settings(r#"{"shortcut":"Ctrl+K"}"#).shortcut, "Ctrl+K");
    }
}
