# akbun-launcher

A keyboard launcher that works the same on macOS, Windows and Linux. One shortcut opens a search box in the upper middle of the screen; typing finds installed apps, VS Code projects and items from your own providers, files and folders, snippets and built-in tools, evaluates arithmetic, or searches the web, and Enter runs the selected row. The goal is the macOS Spotlight experience independent of the OS.

The page is plain HTML and JavaScript with no build step. App discovery, the file index, launching, the clipboard, window moves, the login item and updates are Rust commands. Apps, provider items, snippets and commands are ranked in the page over lists it already holds; files are searched in Rust over an in-memory index, so no keystroke touches the disk.

## What it does

| Feature | How it works |
|---|---|
| Open | Cmd+Space on macOS, Alt+Space on Windows and Linux. Running the binary again also toggles the window |
| Apps | `.app` bundles on macOS, Start Menu shortcuts on Windows, `.desktop` entries on Linux. Rescanned every time the window opens |
| Ranking | Exact, prefix, word prefix, initials (`vsc` for Visual Studio Code), substring, then letters in order |
| VS Code projects | Projects saved with the VS Code Project Manager extension, found by name. Enter opens the folder in VS Code |
| Providers | Commands listed in `providers.json` that print searchable items. Add any list (repositories, bookmarks, documents) without changing the app |
| Files and folders | Names under the home directory, from an in-memory index that follows file changes as they happen on macOS and Windows. Enter opens, Cmd/Ctrl+Enter shows it in its folder |
| Math | `+ - * / % ^` and parentheses. Enter copies the result |
| Clipboard history | "Clipboard History" lists the last 50 copied texts, in memory only. Passwords marked by password managers are skipped on macOS and Windows. Enter copies one back |
| Snippets | Named texts in `snippets.json`, found by name. Enter copies the text |
| Window | Left, Right, Top and Bottom Half, Maximize and Center move the window you were in |
| Web | The last row searches the web for the query |
| Commands | Check for Updates, Launch at Login, Open Settings File, Open Snippets File, Open Providers File, Clear Clipboard History and Quit are rows you search for |
| Dismiss | Escape clears the query, then leaves clipboard history, then hides. Clicking elsewhere hides |

## Directory layout

| Directory | Description |
|---|---|
| `workspace/src/` | The page. HTML, CSS and JavaScript, loaded as is |
| `workspace/src-tauri/` | Rust commands, plugins and the bundle config |
| `workspace/src-tauri/crates/core/` | App discovery, VS Code project list, provider format, file index, clipboard history, snippets, window placement and settings, with no tauri dependency |
| `workspace/test/` | Page logic tests, run on plain node |
| `examples/providers/` | Example provider scripts |
| `wiki/` | Notes the next agent reads before taking over |
| `knowledge/` | Decision records |

## Quick start

Development needs Node and a Rust toolchain.

Install dependencies and launch the app:

```bash
cd workspace
npm install
npm start
```

Run the page tests and the core crate tests. Neither needs a webview:

```bash
npm test
npm run test:rust
```

## Install

Releases ship a macOS dmg and a Windows exe; download yours from the newest `akbun-launcher-v*` release.

- macOS (Apple Silicon): drag the app from the dmg to Applications. The build is unsigned, so remove the quarantine attribute once, then turn off Spotlight's Cmd+Space in System Settings > Keyboard > Keyboard Shortcuts > Spotlight.
- Windows: run the exe. It installs into your user folder without administrator rights. SmartScreen warns about the unsigned build: choose "More info" and then "Run anyway".
- Linux: no release build. Build from source with `npm run dist -- --bundles appimage`. On Wayland, bind a desktop shortcut to the binary; running it again opens the launcher.

Remove the macOS quarantine attribute:

```bash
xattr -cr /Applications/akbun-launcher.app
```

On macOS the first open asks for access to Desktop, Documents and Downloads, which file search reads; a denied folder is left out of results. The window commands need akbun-launcher allowed under System Settings > Privacy & Security > Accessibility and, under Automation, to control System Events. On Linux they need `wmctrl` (X11 sessions only).

Type "Launch at Login" in the launcher to start it with the system, and "Check for Updates" to fetch newer versions.

## Providers

A provider is any program that prints a list of items; the launcher runs every provider in `providers.json` each time the window opens and ranks their items with the apps. Type "Open Providers File" in the launcher to open the file, which is created empty the first time. It lives in the app's config directory:

| OS | Path |
|---|---|
| macOS | `~/Library/Application Support/io.akbun.launcher/providers.json` |
| Windows | `%APPDATA%\io.akbun.launcher\providers.json` |
| Linux | `~/.config/io.akbun.launcher/providers.json` |

Each entry has a `kind`, the tag shown on its rows, and a `command`, the program and its arguments. The command runs without a shell, so pipes and `*` do not work, and a leading `~` in any argument is the home directory. Saved changes apply the next time the window opens.

The example below uses [examples/providers/git-repos.py](examples/providers/git-repos.py), copied to `~/bin/`, to list the Git repositories under `~/git` as `Repo` rows that open in VS Code. This is the macOS and Linux form:

```json
[
  { "kind": "Repo", "command": ["python3", "~/bin/git-repos.py", "~/git"] }
]
```

On Windows the program is `python`, and backslashes in JSON strings are doubled:

```json
[
  { "kind": "Repo", "command": ["python", "~\\bin\\git-repos.py", "~\\git"] }
]
```

A provider must print a JSON array like the one below to stdout and exit with 0 within 3 seconds. `name` is what you search, `sub` is the grey second line and may be left out, and `open` is a URL (anything with `://`) or a file or folder path that Enter opens with the OS default handler:

```json
[
  { "name": "portfolio", "sub": "/Users/me/git/portfolio", "open": "vscode://file/Users/me/git/portfolio" },
  { "name": "team wiki", "open": "https://example.com/wiki" }
]
```

A provider that fails to start, exits with an error, runs longer than 3 seconds or prints anything else shows no rows and does not affect the others. To check one, run its command in a terminal and look at the output.
