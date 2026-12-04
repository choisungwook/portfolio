//! VS Code projects saved by the Project Manager extension
//! (alefragnani.project-manager), so a saved project opens from the launcher.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Project {
    pub name: String,
    pub path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    name: String,
    root_path: String,
    #[serde(default = "yes")]
    enabled: bool,
}

fn yes() -> bool {
    true
}

/// Where the extension keeps the list, under the OS config directory
/// (Application Support, %APPDATA% or ~/.config).
pub fn projects_file(config_dir: &Path) -> PathBuf {
    config_dir.join("Code/User/globalStorage/alefragnani.project-manager/projects.json")
}

/// The extension lets a root path start with `~` or `$home`. Disabled
/// projects are hidden in the extension too, so they are dropped. A broken
/// file shows no projects rather than stopping the app.
// ponytail: remote projects (vscode-remote://...) are skipped; they would
// need their own vscode:// URL form.
pub fn parse_projects(text: &str, home: &Path) -> Vec<Project> {
    let saved: Vec<Saved> = serde_json::from_str(text).unwrap_or_default();
    saved
        .into_iter()
        .filter(|p| p.enabled && !p.root_path.contains("://"))
        .map(|p| {
            let rest = p
                .root_path
                .strip_prefix("$home")
                .or_else(|| p.root_path.strip_prefix('~'));
            let path = match rest {
                Some(rest) => home.join(rest.trim_start_matches(['/', '\\'])),
                None => PathBuf::from(&p.root_path),
            };
            Project {
                name: p.name,
                path: path.to_string_lossy().into_owned(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_expand_home_and_skip_disabled() {
        let text = r#"[
            {"name": "api", "rootPath": "/work/api", "paths": [], "tags": [], "enabled": true},
            {"name": "blog", "rootPath": "$home/blog", "tags": []},
            {"name": "notes", "rootPath": "~/notes"},
            {"name": "old", "rootPath": "/old", "enabled": false},
            {"name": "box", "rootPath": "vscode-remote://ssh-remote+box/srv"}
        ]"#;
        let home = Path::new("/home/me");
        let got = parse_projects(text, home);
        let names: Vec<_> = got.iter().map(|p| (p.name.as_str(), p.path.clone())).collect();
        // Joined the OS's way, so Windows expects a backslash before the rest.
        let under = |rest: &str| home.join(rest).to_string_lossy().into_owned();
        assert_eq!(
            names,
            [("api", "/work/api".to_string()), ("blog", under("blog")), ("notes", under("notes"))]
        );
    }

    #[test]
    fn broken_projects_file_shows_nothing() {
        assert!(parse_projects("not json", Path::new("/")).is_empty());
    }
}
