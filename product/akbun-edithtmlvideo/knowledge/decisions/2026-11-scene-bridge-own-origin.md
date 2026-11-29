---
type: Decision
title: The scene runs in its own origin and talks through an injected bridge
description: scene:// (or /scene/) serves the folder with bridge.js appended; frames come back by postMessage.
tags: [tauri, security]
generated: { by: claude-code/claude-opus-5-5, at: 2026-11-29T08:30:00Z }
---

## 결정

The scene is an iframe on its own origin: `scene://` (a custom protocol serving only the open folder) on desktop, `/scene/` from the web server. Both append `bridge.js` to every HTML file they serve. The app never touches the iframe DOM; it asks for seek and capture by message and gets rgba buffers back as transferables. The scene contract is `window.akbunScene = { duration, captions, ready, seek(t) }`, all optional.

## 이유

- A srcdoc iframe inherits the parent origin, so the canvas would be readable directly. It also hands the scene the app's Tauri IPC and breaks the scene's relative paths (images, deck.json).
- The asset protocol encodes the whole path as one segment, so relative URLs do not resolve inside the folder.
- One-folder protocol plus a message bridge gives relative paths, isolation and capture at once.
- The contract is optional so a still page with only `draw()`, like the prototype, exports as is.
- Motion between deck steps is not interpolated here. The edit folder that akbun-edit-deck-motion builds ships a `video.html` implementing `akbunScene`, so motion code lives in one place; the app only looks for `video.html` before `render.html`, which in that folder is a still renderer.
