//! Providers add rows to the search from outside the app. Each one is a
//! command listed in providers.json that prints a JSON array of items; the
//! launcher runs it on every show and ranks the items with the apps.

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::{Duration, Instant};

/// One entry of providers.json.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct Provider {
    /// The tag shown on the provider's rows, such as "Project" or "Bookmark".
    pub kind: String,
    /// Program and arguments, run without a shell. A leading `~` in any of
    /// them is the home directory.
    pub command: Vec<String>,
}

/// A row any provider can produce, the built-in ones included.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Item {
    #[serde(default)]
    pub kind: String,
    pub name: String,
    #[serde(default)]
    pub sub: String,
    /// A URL (anything with `://`) or a file or folder path. Enter opens it
    /// with the OS default handler.
    pub open: String,
}

/// More than this from one provider is a mistake in the script, not a list
/// anyone picks from.
pub const ITEMS_PER_PROVIDER: usize = 2000;

/// A broken file runs no providers rather than stopping the app.
pub fn parse_providers(text: &str) -> Vec<Provider> {
    serde_json::from_str(text).unwrap_or_default()
}

/// Reads a provider's output. Items without a name or a target are dropped,
/// and every item gets the provider's kind.
pub fn parse_items(kind: &str, stdout: &str) -> Vec<Item> {
    let items: Vec<Item> = serde_json::from_str(stdout).unwrap_or_default();
    items
        .into_iter()
        .filter(|i| !i.name.trim().is_empty() && !i.open.trim().is_empty())
        .take(ITEMS_PER_PROVIDER)
        .map(|i| Item { kind: kind.to_string(), ..i })
        .collect()
}

/// `~` and `~/rest` become paths under `home`; anything else is unchanged.
pub fn expand_home(arg: &str, home: &Path) -> String {
    match arg.strip_prefix('~') {
        Some("") => home.to_string_lossy().into_owned(),
        Some(rest) if rest.starts_with(['/', '\\']) => home.join(&rest[1..]).to_string_lossy().into_owned(),
        _ => arg.to_string(),
    }
}

/// Runs one provider and returns its items. A provider that cannot start,
/// exits with an error or runs past `timeout` is killed and yields nothing.
pub fn run(provider: &Provider, home: &Path, timeout: Duration) -> Vec<Item> {
    use std::process::{Command, Stdio};
    let mut args = provider.command.iter().map(|a| expand_home(a, home));
    let Some(program) = args.next() else {
        return Vec::new();
    };
    let mut command = Command::new(program);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let Ok(mut child) = command.spawn() else {
        return Vec::new();
    };
    // Read on its own thread so a large output cannot fill the pipe and stall
    // the script while we wait for it to exit.
    let mut stdout = child.stdout.take().unwrap();
    let reader = std::thread::spawn(move || {
        let mut out = String::new();
        let _ = std::io::Read::read_to_string(&mut stdout, &mut out);
        out
    });
    let started = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(None) if started.elapsed() < timeout => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Vec::new();
            }
        }
    }
    parse_items(&provider.kind, &reader.join().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn providers_file_and_broken_file() {
        let got = parse_providers(r#"[{"kind": "Bookmark", "command": ["python3", "~/bm.py"]}]"#);
        assert_eq!(got[0].kind, "Bookmark");
        assert_eq!(got[0].command, ["python3", "~/bm.py"]);
        assert!(parse_providers("{").is_empty());
    }

    #[test]
    fn items_take_the_provider_kind_and_need_name_and_target() {
        let out = r#"[
            {"name": "docs", "sub": "team wiki", "open": "https://example.com", "kind": "ignored"},
            {"name": "", "open": "/tmp"},
            {"name": "no target", "open": " "},
            {"name": "home", "open": "/home/me"}
        ]"#;
        let got = parse_items("Bookmark", out);
        assert_eq!(got.len(), 2);
        assert!(got.iter().all(|i| i.kind == "Bookmark"));
        assert_eq!(got[1].sub, "");
        assert!(parse_items("Bookmark", "not json").is_empty());
    }

    #[test]
    fn home_expands_only_at_the_start() {
        let home = Path::new("/home/me");
        assert_eq!(expand_home("~/bin/x", home), home.join("bin/x").to_string_lossy());
        assert_eq!(expand_home("~", home), "/home/me");
        assert_eq!(expand_home("~other", home), "~other");
        assert_eq!(expand_home("a~/b", home), "a~/b");
    }

    #[cfg(unix)]
    fn sh(script: &str) -> Provider {
        Provider { kind: "Test".into(), command: vec!["sh".into(), "-c".into(), script.into()] }
    }

    #[cfg(unix)]
    #[test]
    fn run_reads_output_and_drops_failures() {
        let home = Path::new("/");
        let t = Duration::from_secs(2);
        let ok = run(&sh(r#"echo '[{"name":"a","open":"/tmp"}]'"#), home, t);
        assert_eq!(ok.len(), 1);
        assert_eq!(ok[0].kind, "Test");
        assert!(run(&sh(r#"echo '[{"name":"a","open":"/tmp"}]'; exit 1"#), home, t).is_empty());
        assert!(run(&sh("echo nope"), home, t).is_empty());
        let missing = Provider { kind: "Test".into(), command: vec!["/no/such/program".into()] };
        assert!(run(&missing, home, t).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn run_kills_a_slow_provider() {
        let started = Instant::now();
        assert!(run(&sh("sleep 5"), Path::new("/"), Duration::from_millis(200)).is_empty());
        assert!(started.elapsed() < Duration::from_secs(2));
    }
}
