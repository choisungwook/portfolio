# Architecture

## Shape

One page (`workspace/src`) runs against one of two backends. `backend.js` picks Tauri commands when `window.__TAURI__` exists and the HTTP API of `server.mjs` otherwise, behind the same function names. Everything that is not file or process work lives in the page, and the pure parts of it in `lib.js`, which node also loads.

```mermaid
flowchart LR
  subgraph Page[workspace/src]
    app[app.js] --> lib[lib.js]
    app --> be[backend.js]
    app <-- postMessage --> iframe[scene iframe + bridge.js]
  end
  be -- invoke --> tauri[src-tauri commands.rs]
  be -- fetch /api --> node[server.mjs]
  tauri -- scene:// --> iframe
  node -- /scene/ --> iframe
  tauri -- rgba on stdin --> ff[ffmpeg]
  node -- rgba on stdin --> ff
```

## The scene

The scene is loaded as an iframe from its own URL, `scene://localhost/<entry>` on macOS (`http://scene.localhost/` on Windows) or `/scene/<entry>` from the web server. Both servers append `bridge.js` to every HTML file they serve. Relative paths in the scene resolve inside its folder, and the scene never sees the app's IPC.

The bridge waits for `akbunScene.ready`, or for load plus `document.fonts.ready` plus two frames, then posts `ready` with duration, captions and canvas size. The page answers with `seek` messages; the bridge calls `akbunScene.seek(t)` and, when asked to capture, copies the canvas into an offscreen 2D canvas and posts the rgba buffer back as a transferable.

## Export

One export, from the first seek to the files on disk:

```mermaid
sequenceDiagram
  participant P as page
  participant S as scene (bridge)
  participant B as backend
  participant F as ffmpeg
  P->>B: export_start(fps, w, h)
  B->>F: spawn, stdin piped
  loop each frame i
    P->>S: seek(i/fps, capture)
    S-->>P: rgba buffer
    P->>B: export_frame(raw body)
    B->>F: write stdin
  end
  P->>B: export_finish(srt, fcpxml)
  B->>F: close stdin, wait
  B-->>P: paths
```

A still scene is captured once and the same buffer is sent for every frame. SRT and FCPXML text is built in the page (`lib.js`); the backends only write it. Outputs go to `<scene>/export/<folder name>.*` and are overwritten.

## Command surface

| Tauri command | HTTP | Does |
|---|---|---|
| `launch_args` | | Folder, `--export`, `--frame`, `--out`, `--fps` from the command line |
| `save_snapshot` | | Writes a `--frame` png to the `--out` path |
| `open_project` | `GET /api/project` | Entry file, folder name, `comments.json`. Desktop also sets the folder scene:// serves |
| `save_comments` | `PUT /api/comments` | Writes `comments.json` |
| `export_start` | `POST /api/export/start` | Spawns ffmpeg, returns output paths |
| `export_frame` | `POST /api/export/frame` | One frame of raw rgba, length checked |
| `export_finish` | `POST /api/export/finish` | Closes stdin, waits, writes srt and fcpxml |
| `export_cancel` | `POST /api/export/cancel` | Kills ffmpeg |
| `reveal` | | Shows a file in Finder or Explorer |
| `finish_launch` | | Ends a `--export` run with an exit code |

The ffmpeg argument list exists twice, in `crates/core` and `lib.js`, each with a test. Change both.

## CLI and MCP

`cli/ops.mjs` holds the operations; `cli/akbun-edithtmlvideo.mjs` and `mcp/server.mjs` are thin front ends over it. Comment operations edit `comments.json` with `lib.js`. Rendering runs the app binary with `--frame` or `--export`, because a scene needs a browser engine and the app already has one; the page sees those flags through `launch_args`, does the job and calls `finish_launch`, which prints the result and exits. `save_snapshot` writes the png only to the `--out` path from the command line. The MCP server is newline-delimited JSON-RPC on stdio with no dependencies; `render_frame` returns the png inline so the agent sees it.

`findApp()` looks at `AKBUN_EDITHTMLVIDEO_BIN`, `/Applications`, `~/Applications`, `%LOCALAPPDATA%\akbun-edithtmlvideo`, then the dev build under `src-tauri/target/release`.

## comments.json

The file the review writes and the agent reads:

```json
{ "version": 1, "size": { "width": 1920, "height": 1080 },
  "comments": [{ "id": "c…", "t": 6.5, "rect": { "x": 823, "y": 549, "w": 274, "h": 165 },
                 "body": "…", "createdAt": "2026-11-29T06:41:45.444Z" }] }
```

`rect` is in scene pixels, or `null` for the whole frame.
