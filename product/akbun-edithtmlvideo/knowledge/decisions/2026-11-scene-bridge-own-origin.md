---
type: Decision
title: Each shot runs in its own origin and talks through an injected bridge
description: scene:// (or /shot/) serves the shot folder with bridge.js appended; play, seek, pick and frames go by postMessage.
tags: [tauri, security]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T10:00:00Z }
---

## 결정

Each shot is an iframe on its own origin: `scene://` (a custom protocol serving only the open folder) on desktop, `/shot/` from the web server. Both append `bridge.js` to every HTML file they serve. The app never touches the iframe DOM; it sends `play`, `pause`, `seek` and `pick` by message and gets rgba buffers and picked text back. The shot contract is figure.js's `FIG.shot(LEN, t => ...)` with `?paused`, see [figure shots](2026-12-figure-shots-replace-canvas-scenes.md).

## 이유

- A srcdoc iframe inherits the parent origin, so it would hand the shot the app's Tauri IPC and break the shot's relative `figure.js`.
- The asset protocol encodes the whole path as one segment, so relative URLs do not resolve inside the folder.
- One-folder protocol plus a message bridge gives relative paths, isolation and capture at once.
