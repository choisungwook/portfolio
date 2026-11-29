---
type: Decision
title: Frames go to ffmpeg as raw rgba on stdin
description: No headless Chrome, no Remotion; the app's own webview renders and ffmpeg encodes from a pipe.
tags: [ffmpeg, tauri]
generated: { by: claude-code/claude-opus-5-5, at: 2026-11-29T07:00:00Z }
---

## 결정

Frames are read from the canvas in the app's own webview and written to ffmpeg's stdin as raw rgba (`-f rawvideo -pix_fmt rgba`, libx264, yuv420p): the Tauri raw IPC body on desktop, an HTTP body on the web. A still scene is captured once and the same buffer is sent for every frame.

## 이유

- The prototype used headless Chrome screenshots, which would make every desktop user install Chrome.
- Remotion needs a React build and a paid license above a company size.
- The webview the app already has means ffmpeg is the only extra dependency, the same on macOS and Windows.
- Raw instead of PNG avoids encoding and decoding a PNG per frame. 300 frames at 1080p took about 4 s on an M-series Mac.
- Raw IPC needs `connect-src ipc: http://ipc.localhost` in the CSP. Without it invoke falls back to a JSON message and the frame is rejected.
