# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

concept를 추가할 때마다 `* [제목](파일명.md) - 한 문장 요약.` 형식으로 여기에 한 줄 추가한다. 수정하면 요약을 고치고, 삭제하면 줄을 지운다.

* [Tauri and Rust for macOS, Windows and Linux](2026-12-tauri-for-three-platforms.md) - One codebase for three platforms; why not Swift or Electron.
* [Global shortcut, with running the binary again as the fallback](2026-12-shortcut-with-relaunch-fallback.md) - Default shortcuts and the single-instance toggle for Wayland and taken keys.
* [App commands live in the search results, not in a tray icon](2026-12-commands-in-the-search-box.md) - App commands, clipboard history and window moves are search rows.
* [Apps are rescanned on every show, and opened by path only](2026-12-app-discovery-per-os.md) - Per-OS discovery and why the page never sends a command line.
* [File search uses its own in-memory index of the home directory](2026-12-own-file-index-in-memory.md) - Why not the OS indexes, the watcher on macOS and Windows, and the measured cost.
* [Clipboard history is polled, text only, and never written to disk](2026-12-clipboard-history-in-memory.md) - One-second polling and memory-only storage.
* [Window moves use each OS's own mechanism, with the geometry shared](2026-12-window-moves-per-os.md) - AppleScript, SetWindowPos and wmctrl behind one placement function.
* [Extra search rows come from providers, which are commands that print JSON](2026-12-providers-as-commands.md) - providers.json, the item format, and VS Code projects as the built-in provider.
