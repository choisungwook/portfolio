//! Makes the CLI and the agent skill reachable, so agents can edit what the desktop app shows.

use crate::ops;
use anyhow::{Result, bail};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::process::Command;

const NAME: &str = "akbun-storyboard";

pub fn cli_path(home: &Path) -> PathBuf {
    home.join(".local/bin").join(NAME)
}

/// Only an app in an Applications folder may claim the command. A copy opened
/// from the dmg or from a build folder disappears and would leave a dead link.
pub fn is_installed_app(home: &Path, exe: &Path) -> bool {
    exe.starts_with("/Applications") || exe.starts_with(home.join("Applications"))
}

/// Point `~/.local/bin/akbun-storyboard` at the app binary, which is also the
/// CLI. An older akbun-storyboard there is replaced; another program is not.
#[cfg(unix)]
pub fn link_cli(home: &Path, exe: &Path) -> Result<()> {
    let link = cli_path(home);
    if std::fs::read_link(&link).is_ok_and(|to| to == exe) {
        return Ok(());
    }
    // A dangling link is an app that was moved or removed, so it counts as ours when it points into our app.
    let dangling = !link.exists() && std::fs::read_link(&link).is_ok_and(|to| to.to_string_lossy().contains("akbun-storyboard"));
    if link.symlink_metadata().is_ok() && !dangling && !is_ours(&link) {
        bail!("{} belongs to another program and was left alone", link.display());
    }
    std::fs::create_dir_all(link.parent().unwrap())?;
    // Rename over the old file, so the command never goes missing in between.
    let tmp = link.with_extension(format!("{}.tmp", std::process::id()));
    let _ = std::fs::remove_file(&tmp);
    std::os::unix::fs::symlink(exe, &tmp)?;
    std::fs::rename(&tmp, &link)?;
    Ok(())
}

fn version_of(path: &Path) -> String {
    Command::new(path).arg("--version").output().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default()
}

fn is_ours(path: &Path) -> bool {
    version_of(path).starts_with("akbun-storyboard ")
}

/// Each agent reads skills from its own folder; only agents that are present are listed.
fn skill_files(home: &Path) -> Vec<PathBuf> {
    [".claude", ".codex"].iter().map(|a| home.join(a)).filter(|d| d.is_dir()).map(|d| d.join("skills").join(NAME).join("SKILL.md")).collect()
}

pub fn install_skill(home: &Path) -> Result<Vec<PathBuf>> {
    let files = skill_files(home);
    if files.is_empty() {
        bail!("no ~/.claude or ~/.codex folder; copy `akbun-storyboard skill` output into your agent's skills folder");
    }
    for f in &files {
        std::fs::create_dir_all(f.parent().unwrap())?;
        std::fs::write(f, ops::SKILL)?;
    }
    Ok(files)
}

/// After an update the installed skill must match the new operations. Never adds a skill nobody asked for.
pub fn refresh_skill(home: &Path) {
    for f in skill_files(home) {
        if std::fs::read_to_string(&f).is_ok_and(|t| t != ops::SKILL) {
            let _ = std::fs::write(&f, ops::SKILL);
        }
    }
}

/// What the Connect AI panel shows. `exe` is the running program: a standalone
/// binary is its own command, the app is reached through the link.
pub fn status(home: &Path, exe: &Path) -> Value {
    let in_app = exe.components().any(|c| c.as_os_str().to_string_lossy().ends_with(".app"));
    let cli = if in_app { cli_path(home) } else { exe.to_path_buf() };
    let ready = !in_app || version_of(&cli) == concat!("akbun-storyboard ", env!("CARGO_PKG_VERSION"));
    // The manual used to say /usr/local/bin. A copy left there can win on PATH and stay old.
    let others: Vec<String> = ["/usr/local/bin", "/opt/homebrew/bin"].iter().map(|d| Path::new(d).join(NAME)).filter(|p| p.exists() && *p != cli).map(|p| p.display().to_string()).collect();
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        "cli": cli.display().to_string(),
        "cli_ready": ready,
        "other_copies": others,
        "skills": skill_files(home).iter().map(|f| json!({
            "path": f.display().to_string(),
            "installed": std::fs::read_to_string(f).is_ok_and(|t| t == ops::SKILL),
        })).collect::<Vec<_>>(),
    })
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn script(path: &Path, says: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, format!("#!/bin/sh\necho '{says}'\n")).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[test]
    fn cli_link_replaces_only_our_own() {
        let home = std::env::temp_dir().join(format!("akbun-sb-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let app = home.join("Applications/akbun-storyboard.app/Contents/MacOS/akbun-storyboard");
        script(&app, "akbun-storyboard 9.9.9");
        assert!(is_installed_app(&home, &app) && !is_installed_app(&home, Path::new("/Volumes/x/akbun-storyboard.app/Contents/MacOS/akbun-storyboard")));
        let link = cli_path(&home);
        let points_to_app = || std::fs::read_link(&link).unwrap() == app;
        link_cli(&home, &app).unwrap();
        assert!(points_to_app(), "fresh install");
        link_cli(&home, &app).unwrap();
        std::fs::remove_file(&link).unwrap();
        script(&link, "akbun-storyboard 0.1.0");
        assert_eq!(status(&home, &app)["cli_ready"], false, "an old command is not ready");
        link_cli(&home, &app).unwrap();
        assert!(points_to_app(), "an old standalone binary is replaced");
        script(&app, concat!("akbun-storyboard ", env!("CARGO_PKG_VERSION")));
        assert_eq!(status(&home, &app)["cli_ready"], true);
        std::fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink("/gone/akbun-storyboard.app/Contents/MacOS/akbun-storyboard", &link).unwrap();
        link_cli(&home, &app).unwrap();
        assert!(points_to_app(), "a link to a moved app is repaired");
        std::fs::remove_file(&link).unwrap();
        script(&link, "something else");
        assert!(link_cli(&home, &app).is_err());
        assert!(std::fs::read_to_string(&link).unwrap().contains("something else"), "another program is left alone");
    }

    #[test]
    fn skill_is_refreshed_only_where_it_was_installed() {
        let home = std::env::temp_dir().join(format!("akbun-sb-skill-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        assert!(install_skill(&home).is_err());
        std::fs::create_dir_all(home.join(".claude")).unwrap();
        refresh_skill(&home);
        assert_eq!(status(&home, Path::new("/bin/akbun-storyboard"))["skills"][0]["installed"], false);
        let f = install_skill(&home).unwrap().remove(0);
        std::fs::write(&f, "old").unwrap();
        refresh_skill(&home);
        assert_eq!(status(&home, Path::new("/bin/akbun-storyboard"))["skills"][0]["installed"], true);
    }
}
