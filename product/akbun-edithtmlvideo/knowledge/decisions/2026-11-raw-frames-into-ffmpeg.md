---
type: Decision
title: Frames go to ffmpeg as raw rgba on stdin
description: No headless Chrome, no Remotion; the app's webview rasterizes the shot SVG and ffmpeg encodes from a pipe.
tags: [ffmpeg, tauri]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T10:00:00Z }
---

## 결정

For each frame the bridge seeks the shot, serializes its SVG, draws it over the page background on a canvas in the app's own webview, and the rgba goes to ffmpeg's stdin (`-f rawvideo -pix_fmt rgba`, libx264, yuv420p): the Tauri raw IPC body on desktop, an HTTP body on the web.

## 이유

- The skill's `render.sh` starts headless Chrome once per frame, about 10 s per second of video, and would make every desktop user install Chrome.
- Remotion needs a React build and a paid license above a company size.
- The webview the app already has means ffmpeg is the only extra dependency, the same on macOS and Windows.
- Raw instead of PNG avoids encoding and decoding a PNG per frame.
- The rasterized SVG matched a `render.sh` frame of the same shot and time to a mean channel difference of 0.002 (max 25 on antialiased edges), so the export is the picture the skill approved.
- Raw IPC needs `connect-src ipc: http://ipc.localhost` in the CSP. Without it invoke falls back to a JSON message and the frame is rejected.
