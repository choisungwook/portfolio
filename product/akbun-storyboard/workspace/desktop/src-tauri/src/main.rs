#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;

fn main() {
    // The app binary is the CLI too, so installing the app installs the command
    // and both are always the same version.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if is_cli(args.first().map(String::as_str)) {
        std::process::exit(akbun_storyboard::cli(args));
    }
    app::run();
}

/// macOS can pass flags of its own to an app it opens (-psn_…, -NS…, -Apple…).
/// Taking one of those for a command would keep the window from opening.
fn is_cli(first: Option<&str>) -> bool {
    first.is_some_and(|a| !a.starts_with('-') || matches!(a, "-h" | "--help" | "-V" | "--version" | "--data"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_commands_are_cli_calls() {
        for a in ["project_list", "mcp", "typo", "--version", "--data"] {
            assert!(super::is_cli(Some(a)), "{a}");
        }
        for a in [None, Some("-psn_0_1234"), Some("-NSDocumentRevisionsDebugMode")] {
            assert!(!super::is_cli(a), "{a:?}");
        }
    }
}
