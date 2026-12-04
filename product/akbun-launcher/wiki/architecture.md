# Architecture

## Process structure

One process, one window labelled `main`. The window is created hidden at startup, frameless, always on top, out of the taskbar, and 680 logical pixels wide. On macOS the app runs with the Accessory activation policy, so it has no Dock icon.

| Part | File | Role |
|---|---|---|
| Entry and plugins | `src-tauri/src/lib.rs` | Plugin setup, settings load, shortcut registration, `toggle`, hide on focus loss |
| Commands | `src-tauri/src/commands.rs` | Everything the page invokes |
| Tools | `src-tauri/src/tools.rs` | File index state, clipboard watcher, snippets file, provider runs and the VS Code provider, window moves per OS |
| Updates | `src-tauri/src/update.rs` | Check for Updates through the updater plugin, with native dialogs |
| Core crate | `src-tauri/crates/core/src/lib.rs` | App scanners for all three platforms, desktop entry parsing, settings |
| Core files | `src-tauri/crates/core/src/files.rs` | Home directory walk and name search |
| Core projects | `src-tauri/crates/core/src/projects.rs` | Project Manager file location and parsing |
| Core providers | `src-tauri/crates/core/src/providers.rs` | providers.json and item formats, `~` expansion |
| Core tools | `src-tauri/crates/core/src/tools.rs` | Clipboard history rules, snippet parsing, window placement math |
| Page logic | `src/search.js` | Ranking and the calculator, pure, tested on node |
| Page | `src/app.js` | Rows, keyboard handling, window height |

Plugins: single-instance, global-shortcut, autostart, clipboard-manager, dialog, opener, updater. The page uses none of them directly; its capability is only `core:default`.

## Background threads

| Thread | When it runs | Cost |
|---|---|---|
| File indexer | On the first show; again on a show after the watcher reports lost events, or on Linux when the index is older than 10 minutes | One breadth-first walk of the home directory, about 2 s for 180k entries; skips hidden directories and `node_modules`, `target`, `__pycache__`, `venv`, `Library`, `AppData`, `vendor`; at most 12 levels and 300k entries |
| Clipboard watcher | Every second | Reads the clipboard text and compares it with the last one; skips texts marked by password managers |

On macOS and Windows a `notify` watcher on the home directory (one FSEvents stream or one ReadDirectoryChangesW handle) starts with the first build. Each event path goes to `Index::apply`, which drops that path and everything under it, then adds whatever is there now, ignoring paths the walk would skip; about 0.3 ms at 177k entries. A content or metadata change goes to `Index::touch` instead, which leaves an already indexed folder alone, because Windows reports every child change as a write to the parent too. Events that arrive during a rebuild are queued under the index lock and replayed on the new index. Lost events set a `rescan` flag under the same lock, so a rebuild that is already running cannot clear it. Linux has no watcher because inotify needs one watch per folder.

The index holds each entry's path relative to home, the offset of its name and a folder flag: about 20 MB for 180k entries. A search scans it with ASCII case ignored and no allocation per entry, about 10 ms, on Tauri's async pool rather than the main thread.

## Show flow

1. The global shortcut, a second launch of the binary (single-instance callback) or the first start without `--hidden` calls `toggle`.
2. If the window is visible, `toggle` hides it. Otherwise it records the foreground window (Windows), unhides the app (macOS), rebuilds the file index if there is none or it is stale, moves the window to the horizontal centre of the monitor under the cursor, a fifth of the way down, shows and focuses it, and emits `launcher://shown`.
3. The page returns to the main mode, clears the query, focuses the input, and invokes `apps_list`, `autostart_get` and `snippets_list`. It also invokes `items_list` without waiting; provider items join the rows when it answers.
4. Each keystroke rebuilds the rows in the page and invokes `launcher_resize` with the height they need: 64 px for the bar plus 44 px a row, at most nine rows, plus 13 px of list padding. With two or more characters it also invokes `files_search`; the answer is used only if the query has not changed.
5. Losing focus hides the window (`WindowEvent::Focused(false)`). Every other hide goes through `hide`, which on macOS also hides the app so the keyboard returns to the previous app.

The login item passes `--hidden`, so a start at login stays out of sight.

## Launch flow

The page sends the `path` of a row from `apps_list`, never a command line.

- macOS and Windows: the opener plugin opens the `.app` or `.lnk`.
- Linux: Rust re-reads the `.desktop` file, removes the Exec field codes and runs `sh -c "<exec> &"` from the home directory.

## Window move flow

The window commands compute the target rectangle from the work area of the monitor the launcher is on, hide the launcher, then move the window the user was in.

| OS | How | Needs |
|---|---|---|
| macOS | `osascript` tells System Events to set position and size of window 1 of the frontmost process, in points | Accessibility and Automation (System Events) permissions |
| Windows | `SetWindowPos` on the window recorded by `GetForegroundWindow` before the launcher showed | Nothing |
| Linux | `wmctrl -r :ACTIVE:` removes maximize, then sets the geometry | `wmctrl`, an X11 session |

A failure shows a native error dialog with the reason.

## Invoke surface

| Command | Arguments | Returns |
|---|---|---|
| `apps_list` | none | `[{ name, path }]` sorted by name, deduplicated by name |
| `app_open` | `path` | nothing; error string on failure |
| `web_search` | `query` | nothing; opens the default browser |
| `copy_text` | `text` | nothing |
| `launcher_hide` | none | nothing |
| `files_search` | `query` | up to 6 `{ name, path, is_dir }` |
| `file_open` | `path` | nothing; opens with the default app, folders in the file manager |
| `file_reveal` | `path` | nothing; shows the item in its folder |
| `clipboard_list` | none | copied texts, newest first, at most 50 |
| `clipboard_clear` | none | nothing |
| `snippets_list` | none | `[{ name, text }]`; writes an example file first if none exists |
| `snippets_open` | none | nothing; opens snippets.json |
| `items_list` | none | `[{ kind, name, sub, open }]` from the VS Code provider and every provider in providers.json |
| `item_open` | `open` | nothing; a URL opens in its registered app, anything else as a file or folder |
| `providers_open` | none | nothing; opens providers.json, creating `[]` first if none exists |
| `window_snap` | `action`: `left-half`, `right-half`, `top-half`, `bottom-half`, `maximize`, `center` | nothing; error string and dialog on failure |
| `launcher_resize` | `height` in logical px | nothing |
| `autostart_get` | none | `bool` |
| `autostart_toggle` | none | new `bool` |
| `settings_open` | none | nothing; opens settings.json in the default editor |
| `update_check` | none | nothing; the result is a native dialog |
| `quit` | none | nothing |

Event: `launcher://shown`, emitted to the page on every show.

## Files in the config directory

`snippets.json` is a JSON array of `{ "name", "text" }`, read on every show. The clipboard history is never written to disk.

`providers.json` is a JSON array of `{ "kind", "command" }`, read on every show. `kind` is the tag on the provider's rows; `command` is the program and its arguments, run without a shell, where a leading `~` is the home directory. A provider must print a JSON array of `{ "name", "sub", "open" }` to stdout and exit with 0 within 3 seconds; `open` is a URL or a path. All providers run at the same time; one that fails, times out or prints something else shows no rows and does not affect the others.

An example that lists the Git repositories under `~/git` and opens them in VS Code (on Windows use `python` and the full path):

```json
[{ "kind": "Repo", "command": ["python3", "~/bin/git-repos.py", "~/git"] }]
```

The script is [examples/providers/git-repos.py](../examples/providers/git-repos.py).

The VS Code provider is built in: it reads the Project Manager extension's `projects.json` under the OS config directory and produces `Project` rows that open through `vscode://file`, leaving out disabled, remote and missing folders.

## Settings

`settings.json` in the app config directory (`io.akbun.launcher`). It holds one field, `shortcut`, in the global-shortcut plugin's syntax such as `Cmd+Space`, `Alt+Space` or `Ctrl+Shift+K`. The file is written with defaults on first start; an unreadable file falls back to defaults. Changes apply on restart.
