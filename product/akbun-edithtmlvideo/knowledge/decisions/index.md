# Decisions

## 목록

* [HTML shots get their own app, not a place in akbun-makevideo](2026-11-separate-export-app.md) - Playing and editing HTML shots is a separate product; akbun-makevideo stays a timeline editor over media files.
* [Each shot runs in its own origin and talks through an injected bridge](2026-11-scene-bridge-own-origin.md) - scene:// or /shot/ serves the shot folder with bridge.js appended; play, seek, pick and frames go by postMessage.
* [Frames go to ffmpeg as raw rgba on stdin](2026-11-raw-frames-into-ffmpeg.md) - No headless Chrome, no Remotion; the app's webview rasterizes the shot SVG and ffmpeg encodes from a pipe.
* [CLI and MCP render by running the app headless](2026-11-agents-drive-the-app-headless.md) - Comment tools edit comments.json; frame and export run the app with --shot/--frame or --export.
* [figure.js shots replace the canvas scene contract](2026-12-figure-shots-replace-canvas-scenes.md) - Shots redraw every frame themselves from FIG.shot(LEN, t => ...); window.akbunScene is gone.
* [Edits rewrite the shot HTML; block positions come later](2026-12-edits-rewrite-the-shot-html.md) - Order, CUE, LEN, SAY and text are written back into the files; moving blocks is the next step.
