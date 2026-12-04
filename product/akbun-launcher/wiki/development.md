# Development

## Build and run

The page runs as is with no bundler; Rust compiles on `npm start`. Node and a Rust toolchain are needed, plus on Linux the WebKitGTK development packages (`libwebkit2gtk-4.1-dev librsvg2-dev patchelf`).

Run the app locally:

```bash
cd workspace
npm install
npm start
```

Run the page tests and the core crate tests. Neither needs an app binary, so both run on Linux CI:

```bash
npm test
npm run test:rust
```

Build an installer for the current platform. The updater artifact needs the signing key:

```bash
TAURI_SIGNING_PRIVATE_KEY=$(cat ~/.tauri/akbun-launcher.key) TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" npm run dist
```

## Release

`.github/workflows/release-akbun-launcher.yml` runs on every master push that touches `workspace/`.

1. A matrix builds the macOS dmg (macos-latest, arm64) and the Windows NSIS installer (windows-latest). Linux is not released; the code still builds there from source. tauri-action creates the release `akbun-launcher-v<version>`; GitHub creates the tag with it.
2. After both finish, one job appends the change list to the release notes and copies `latest.json` to the fixed `akbun-launcher-updater` release, which is the updater endpoint.

The version lives only in `workspace/package.json`. Bump it in the same commit as any change under `workspace/`. A forgotten bump does not fail: the action republishes over the existing release and installed copies see no update. Check `gh release list` after a merge.

The updater private key is `~/.tauri/akbun-launcher.key` and the repository secret `TAURI_SIGNING_PRIVATE_KEY_LAUNCHER`. Without the secret the release still goes green but has no `.sig` and no `latest.json`. Losing the key means installed copies can never update again.

## Caveats

- macOS: Spotlight keeps Cmd+Space until the user turns it off. Registration does not fail, so the app cannot detect the conflict.
- Wayland: global shortcuts do not reach apps. The user binds a desktop shortcut to the binary; the second launch toggles the window.
- Linux: no release build, so no self update. A locally built AppImage still gets a correct login item, which points at the AppImage path.
- Windows: the updater exits the app to run the installer, so nothing after `download_and_install` runs there.
- Window commands: macOS needs two permissions, Accessibility and Automation (control System Events). `src-tauri/Info.plist` carries `NSAppleEventsUsageDescription`, without which the Automation request fails with -1743 and no prompt. A development binary run from a terminal borrows the terminal app's permissions, so only an installed dmg tests the real prompts. Windows leaves a few pixels at the edges because the rectangle includes the invisible resize border. Linux needs `wmctrl` and an X11 session.
- File search covers the home directory only, by name. On macOS and Windows a file watcher keeps the index current within a fraction of a second; on Linux it is up to 10 minutes stale. On macOS the first index build reads Desktop, Documents and Downloads, and each raises its own privacy prompt; the build waits for the first open so a login start raises none. A denied folder is simply absent from results. The app is ad-hoc signed, so an update can reset these grants and the prompts return. The skip list is `SKIP` in `crates/core/src/files.rs`.
- Clipboard history holds text only, never images or files, and is lost on quit by design. Texts marked by password managers (`org.nspasteboard.ConcealedType` and `TransientType` on macOS, `ExcludeClipboardContentFromMonitorProcessing` on Windows) are skipped; Linux has no marker the clipboard library can read, so it keeps them.
- Testing the real window steals keyboard focus from whatever is in front. Check layout and keys in the static page; run the app only when the window itself is the question.
- Debug builds do not open devtools on start: the devtools window takes focus and the launcher hides itself.
- Focus: the window hides on any focus loss, including a native dialog it opened. The update dialogs still show; the launcher is simply gone behind them.
