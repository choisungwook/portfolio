# akbun-edithtmlvideo

Turns an HTML scene into a video for DaVinci Resolve, and lets you review it with area comments. The scene is a page that draws on a 1920×1080 `<canvas>`; the app steps it frame by frame, pipes the pixels into ffmpeg, and writes an MP4, an SRT and an FCPXML next to the scene. It runs as a desktop app (Tauri, macOS and Windows) and as a web app (a node server on localhost); both use the same page.

Editing is not here. Writing the scene, its timing and its captions is the job of whatever produces the folder; this app only plays, reviews and exports it.

## What it does

| Feature | How it works |
|---|---|
| Open a scene | A folder holding `video.html`, `render.html` or `index.html`, first match wins. An edit folder made by akbun-edit-deck-motion (`motion.py build`) opens through its `video.html`, which implements the scene contract below. The desktop app opens it from Open Folder… or the command line; the web app takes it as the server argument |
| Play and scrub | Play, pause, the seek bar and Space. An animated scene is driven through `window.akbunScene.seek(t)`; a scene without it is a still frame |
| Area comments | Pause, drag over the picture, type, Save. The time, the rectangle in scene pixels and the text go to `comments.json` in the scene folder, where an agent reads them. A click without a drag comments on the whole frame |
| Export | FPS 24, 25, 30 or 60. Writes `export/<folder>.mp4` (H.264, yuv420p), `.srt` from the scene's captions, and `.fcpxml` with the mp4 as one clip on a timeline of the same length |
| Headless | `akbun-edithtmlvideo --export [--fps 30] <folder>` exports, `--frame <t> --out f.png <folder>` saves one frame; each prints the path and exits, code 1 on failure |
| CLI and MCP | For agents: read and write comments, render a frame to look at, export. See below |
| Update | Check for Updates… in the toolbar (desktop) |

In Resolve: File > Import > Timeline for the `.fcpxml`, then import the `.srt` onto a subtitle track.

## For agents: CLI and MCP

Both need node 22+ and nothing to install. Comment tools edit `comments.json` directly; `frame` and `export` run the desktop app headless, so it has to be installed (or `AKBUN_EDITHTMLVIDEO_BIN` set to its executable).

The CLI prints JSON:

```bash
node product/akbun-edithtmlvideo/workspace/cli/akbun-edithtmlvideo.mjs --help
```

| Command | Does |
|---|---|
| `info <dir>` | Entry file, comment count, exported files |
| `comments <dir>` | `comments.json` |
| `comment-add <dir> --t 6.5 --body "…" [--rect x,y,w,h]` | Adds a comment |
| `comment-rm <dir> <id>` | Deletes one, for example once addressed |
| `frame <dir> --t 6.5 [--out f.png]` | Renders one frame |
| `export <dir> [--fps 30]` | mp4, srt, fcpxml into `export/` |

Register the MCP server with Claude Code (use absolute paths):

```bash
claude mcp add akbun-edithtmlvideo -- node /path/to/portfolio/product/akbun-edithtmlvideo/workspace/mcp/server.mjs
```

Tools: `scene_info`, `list_comments`, `add_comment`, `delete_comment`, `render_frame` (returns the PNG as an image), `export_video`. The loop it is built for: list comments, change the scene, `render_frame` at each comment's `t` to check, delete the comments addressed, export.

## Scene contract

What a scene page may define, all of it optional:

```js
// all optional; without it the page is exported as a 5 s still
window.akbunScene = {
  duration: 10,                 // seconds
  captions: [{ start: 0, end: 3, text: '...' }],
  ready: Promise,               // resolve when fonts and data are loaded
  seek(t) { draw(t) },          // draw the frame at t seconds; may return a Promise
};
```

The first `canvas#c`, or else the first `<canvas>`, is captured. [examples/vllm-steps](./workspace/examples/vllm-steps/index.html) is a complete animated scene.

## Directory layout

| Directory | Description |
|---|---|
| `workspace/src/` | The page, shared by both apps. `bridge.js` is injected into the scene |
| `workspace/server.mjs` | The web app: serves the page and one scene folder, runs ffmpeg |
| `workspace/cli/` | CLI, and `ops.mjs` which the MCP server shares |
| `workspace/mcp/` | stdio MCP server |
| `workspace/src-tauri/` | The desktop app. `crates/core` holds the pure parts and their tests |
| `workspace/examples/` | Sample scenes |
| `workspace/test/` | Page logic tests on plain node |
| `wiki/` | Notes the next agent reads before taking over |
| `knowledge/` | Decision records |

## Quick start

Both apps need ffmpeg on the machine.

```bash
brew install ffmpeg
```

On Windows: `winget install ffmpeg`.

Run the web app on the sample scene and open the printed URL:

```bash
cd product/akbun-edithtmlvideo/workspace && node server.mjs examples/vllm-steps
```

Run the desktop app in development (needs a Rust toolchain):

```bash
cd product/akbun-edithtmlvideo/workspace && npm install && npm start
```

## Install

Download the dmg (macOS, Apple Silicon) or the exe installer (Windows) from the `akbun-edithtmlvideo-v*` release. The builds are unsigned. On macOS, after moving the app to Applications:

```bash
xattr -cr /Applications/akbun-edithtmlvideo.app
```

On Windows choose "More info" and then "Run anyway" past the SmartScreen warning.
