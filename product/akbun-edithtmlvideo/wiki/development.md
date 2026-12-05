# Development

## Run

The web app needs only node and ffmpeg:

```bash
cd product/akbun-edithtmlvideo/workspace && node server.mjs examples/shots --port 5180
```

The desktop app also needs Rust. `npm start` runs `tauri dev`; devtools open in debug builds.

```bash
npm install && npm start
```

A built app can be checked without touching its window:

```bash
src-tauri/target/release/bundle/macos/akbun-edithtmlvideo.app/Contents/MacOS/akbun-edithtmlvideo --export "$PWD/examples/shots"
```

The CLI and MCP server pick up that dev build when no app is installed:

```bash
node cli/akbun-edithtmlvideo.mjs frame examples/shots --shot s01.html --t 3 --out /tmp/f.png
```

## Test

Page logic and the MCP server's file tools on node, and the Rust core without Tauri:

```bash
npm test && npm run test:rust
```

## Release

`.github/workflows/release-akbun-edithtmlvideo.yml`. Pull requests run the tests on ubuntu. A push to master builds macOS (arm64 dmg) and Windows (NSIS) with tauri-action into the release `akbun-edithtmlvideo-v<version>`, then copies `latest.json` to the fixed tag `akbun-edithtmlvideo-updater` the app polls. Bump `version` in `workspace/package.json` with every change under `workspace/`.

The updater key is `~/.tauri/akbun-edithtmlvideo.key` on the machine that created it, and the repository secrets `TAURI_SIGNING_PRIVATE_KEY_EDITHTMLVIDEO` and `TAURI_SIGNING_PRIVATE_KEY_EDITHTMLVIDEO_PASSWORD`. Losing the key means installed copies can never update again.

## Traps already hit

- **CSP must name `connect-src ipc: http://ipc.localhost`.** Without it the IPC fetch is blocked, invoke silently falls back to a JSON message, and `export_frame` rejects the frame with "frame must be sent as raw bytes".
- A headless run (`--export`, `--frame`) still opens its window for a moment. A hidden window would throttle `requestAnimationFrame`, which the bridge waits on.
- `export_frame` and `export_finish` are `async` so the blocking pipe write and wait run off the main thread.
- The shot iframe is a different origin from the app on desktop, so nothing may reach into `contentWindow.document`; everything goes through the bridge. On the web it is the same origin, which makes debugging from the console easy but must not be relied on.
- `const FIG` in figure.js is a global binding, not a `window` property. The bridge reads `typeof FIG`, never `window.FIG`.
- `figure.js` replaces `document.body` with its SVG, so the shot's own `<script>` elements are gone from the DOM after it runs. The bridge, appended after them, still runs.
- The SVG has no background rectangle; the page background shows through. The export capture fills the canvas with the body background before drawing the SVG.
- A Browser pane that is hidden throttles requestAnimationFrame to nothing, so playback looks frozen there. Measure frame pacing only with the pane on screen.
- Check that the live picture is the render.sh picture by comparing `document.querySelector('svg').outerHTML` after `FIG.seek(N/30)` with the `<svg>` in `chrome --headless=new --dump-dom "file://…/sNN.html?f=N"`. They were byte-identical for s03, s05 and s08 of the 2026-12-05 episode.
- The web export is slower than the desktop one: about 8 MB of rgba per frame goes over HTTP. The web app exported the 29 s sample (696 frames at 24 fps) in about 45 s; the SVG rasterizing in the shot adds to each frame.
