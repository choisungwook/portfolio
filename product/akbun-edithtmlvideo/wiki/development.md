# Development

## Run

The web app needs only node and ffmpeg:

```bash
cd product/akbun-edithtmlvideo/workspace && node server.mjs examples/vllm-steps --port 5180
```

The desktop app also needs Rust. `npm start` runs `tauri dev`; devtools open in debug builds.

```bash
npm install && npm start
```

A built app can be checked without touching its window:

```bash
src-tauri/target/release/bundle/macos/akbun-edithtmlvideo.app/Contents/MacOS/akbun-edithtmlvideo --export "$PWD/examples/vllm-steps"
```

The CLI and MCP server pick up that dev build when no app is installed:

```bash
node cli/akbun-edithtmlvideo.mjs frame examples/vllm-steps --t 3 --out /tmp/f.png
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
- The scene iframe is a different origin from the app, so nothing may reach into `contentWindow.document`; everything goes through the bridge.
- The web export is slower than the desktop one: about 8 MB of rgba per frame goes over HTTP. The desktop app wrote 300 1080p frames in about 4 s on an M-series Mac.
