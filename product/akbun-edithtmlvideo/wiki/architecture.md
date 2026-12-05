# Architecture

## Shape

One page (`workspace/src`) runs against one of two backends. `backend.js` picks Tauri commands when `window.__TAURI__` exists and the HTTP API of `server.mjs` otherwise, behind the same function names. Everything that is not file or process work lives in the page, and the pure parts of it in `lib.js`, which node also loads. The backends only list, write and trash files and run ffmpeg; reading `CUE`, `LEN`, `SAY` and rewriting shot text happens in `lib.js`.

```mermaid
flowchart LR
  subgraph Page[workspace/src]
    app[app.js] --> lib[lib.js]
    app --> be[backend.js]
    app <-- postMessage --> iframe[two shot iframes + bridge.js]
  end
  be -- invoke --> tauri[src-tauri commands.rs]
  be -- fetch /api --> node[server.mjs]
  tauri -- scene:// --> iframe
  node -- /shot/ --> iframe
  tauri -- rgba on stdin --> ff[ffmpeg]
  node -- rgba on stdin --> ff
```

## The shots

A shot folder holds `sNN.html` files and the `figure.js` they load. The page reads every shot's text, orders them by `shots.json` (shots it does not list follow by name), and lays them end to end on one clock (`lib.timeline`).

Each shot is loaded as an iframe from its own URL, `scene://localhost/<file>?paused` on macOS (`http://scene.localhost/` on Windows) or `/shot/<file>?paused` from the web server. Both servers append `bridge.js` to every HTML file they serve, so the shot's relative `figure.js` resolves inside the folder and the shot never sees the app's IPC.

With `?paused`, `figure.js` draws t=0 and waits. The bridge waits for load, fonts and two frames, redraws (a `host()` title is measured, so the font must be in), then posts `ready` with `len`. The page answers with:

| Message | Bridge does |
|---|---|
| `play {t}` | `FIG.play(t)`: the shot runs its own requestAnimationFrame clock and holds its last frame |
| `pause` | `FIG.pause()` |
| `seek {t, capture}` | `FIG.seek(t)`; with capture, serializes the SVG, draws it over the page background on a canvas and posts the rgba buffer back as a transferable |
| `pick {t, x, y}` | Redraws with `FIG.trace` on, so each `<text>` carries `data-line`, the shot line that drew it, and returns the text under the point |

There are two iframes. One is on screen; the other loads the next shot paused at t=0, so → swaps to a picture that is already drawn and sends `play`. The page keeps its own clock only for the playhead.

## Edits

Every edit is a text rewrite in `lib.js` followed by a write of the whole file and a reload of the frames that show it.

| Edit | Rewrite |
|---|---|
| Narration timing | `setCue`: the one `const CUE = [...]` line, kept in order and 0.1 s apart (`moveCue`) |
| Shot length | `setLen`: `const LEN = n`, never before the last line's start plus 0.5 s (`clampLen`) |
| Narration text | `setSay`: `const SAY = [...]` as double-quoted strings, inserted after `LEN` if missing |
| On-screen text | `replaceLiteral`: scans the inline scripts for string literals (skipping comments), takes the one on the traced line, or the only one with that text, and refuses otherwise |
| Order | `shots.json` `{ order: [...] }` |
| Duplicate, delete | A copy as `s03b.html`; a move to `.trash/<ms>-<name>` |

## Export

One export, from the first seek to the files on disk:

```mermaid
sequenceDiagram
  participant P as page
  participant S as shot (bridge)
  participant B as backend
  participant F as ffmpeg
  P->>B: export_start(fps, w, h)
  B->>F: spawn, stdin piped
  loop each shot, each frame k
    P->>S: seek(k/fps, capture)
    S-->>P: rgba buffer
    P->>B: export_frame(raw body)
    B->>F: write stdin
  end
  P->>B: export_finish(srt, fcpxml)
  B->>F: close stdin, wait
  B-->>P: paths
```

Export goes through the hidden iframe, shot by shot. SRT (from each shot's `CUE` and `SAY`, shifted by the shot's start) and FCPXML text is built in the page (`lib.js`); the backends only write it. Outputs go to `<folder>/export/<name>.*` and are overwritten, where name is the folder, or its parent when the folder is `fig`.

## Command surface

| Tauri command | HTTP | Does |
|---|---|---|
| `launch_args` | | Folder, `--export`, `--shot`, `--frame`, `--out`, `--fps` from the command line |
| `save_snapshot` | | Writes a `--frame` png to the `--out` path |
| `open_project` | `GET /api/project` | Shot names and texts, `shots.json`, `comments.json`, export name. Desktop also sets the folder scene:// serves |
| `write_file` | `PUT /api/file` | Writes a shot, `shots.json` or `comments.json`; any other name is refused |
| `trash_file` | `POST /api/trash` | Moves a shot to `.trash/` |
| `export_start` | `POST /api/export/start` | Spawns ffmpeg, returns output paths |
| `export_frame` | `POST /api/export/frame` | One frame of raw rgba, length checked |
| `export_finish` | `POST /api/export/finish` | Closes stdin, waits, writes srt and fcpxml |
| `export_cancel` | `POST /api/export/cancel` | Kills ffmpeg |
| `reveal` | | Shows a file in Finder or Explorer |
| `finish_launch` | | Ends a `--export` run with an exit code |

The ffmpeg argument list exists twice, in `crates/core` and `lib.js`, each with a test. Change both.

## CLI and MCP

`cli/ops.mjs` holds the operations; `cli/akbun-edithtmlvideo.mjs` and `mcp/server.mjs` are thin front ends over it. Comment operations edit `comments.json` with `lib.js`. Rendering runs the app binary with `--shot <file> --frame <t>` or `--export`, because a shot needs a browser engine and the app already has one; the page sees those flags through `launch_args`, does the job and calls `finish_launch`, which prints the result and exits. `save_snapshot` writes the png only to the `--out` path from the command line. The MCP server is newline-delimited JSON-RPC on stdio with no dependencies; `render_frame` returns the png inline so the agent sees it.

`findApp()` looks at `AKBUN_EDITHTMLVIDEO_BIN`, `/Applications`, `~/Applications`, `%LOCALAPPDATA%\akbun-edithtmlvideo`, then the dev build under `src-tauri/target/release`.

## comments.json

The file the review writes and the agent reads:

```json
{ "version": 2, "size": { "width": 1920, "height": 1080 },
  "comments": [{ "id": "c…", "shot": "s03.html", "t": 6.5, "rect": { "x": 823, "y": 549, "w": 274, "h": 165 },
                 "body": "…", "createdAt": "2026-12-05T06:41:45.444Z" }] }
```

`t` is seconds inside that shot. `rect` is in 1920×1080 pixels, or `null` for the whole frame.
