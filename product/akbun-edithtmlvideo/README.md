# akbun-edithtmlvideo

Plays akbun-explainer-figure shots like slides and edits them. A shot is an HTML file (`fig/sNN.html`) that draws a 1920×1080 SVG through `figure.js`. The app opens the shot folder, plays the shots in order in real time so they can be recorded with a voice-over, and writes every edit (order, narration timing, shot length, on-screen text) back into the files. The HTML stays the truth; MP4, SRT and FCPXML are exported from it. It runs as a desktop app (Tauri, macOS and Windows) and as a web app (a node server on localhost); both use the same page.

## What it does

| Feature | How it works |
|---|---|
| Open a shot folder | A folder of `sNN.html` shots with their `figure.js`, usually an episode's `fig/`. The desktop app opens it from Open Folder… or the command line; the web app takes it as the server argument |
| Play like slides | → or Space starts the shot on screen if it has not run yet, otherwise the next shot. ← goes back a shot, R replays it, K pauses. A shot stops on its last frame. The next shot is already loaded behind the current one, so the switch has no blank frame |
| Fullscreen | Fullscreen or F. The picture keeps 16:9 on black |
| Timeline | Shots end to end, the narration lines (`CUE`, labelled with `SAY`) under them, comment marks below. Click to seek, Zoom to stretch |
| Reorder, duplicate, delete | Drag a shot on the timeline, or ◀ Move / Move ▶. The order goes to `shots.json`; file names do not change. Duplicate writes `s03b.html`. Delete moves the file to `.trash/` in the folder |
| Narration timing | Drag a line on the timeline, or type in the shot panel. The new `CUE` is written into the shot's `const CUE = [...]` |
| Shot length | Drag the right edge of a shot, or type it. Written into `const LEN = n` |
| Narration text | Type in the shot panel. Written into `const SAY = [...]`, which the SRT is made from |
| On-screen text | Edit text, click a label in the picture, type, Save to HTML. The string literal that drew it is replaced in the shot file |
| Area comments | Comment, pause, drag over the picture, type, Save. Shot, time, rectangle and text go to `comments.json`, where an agent reads them |
| Export | All shots in order at FPS 24, 25, 30 or 60 into `export/<episode>.mp4` (H.264, yuv420p), `.srt` from `SAY`, and `.fcpxml` with the mp4 as one clip |
| Headless | `akbun-edithtmlvideo --export [--fps 30] <folder>` exports, `--shot s03.html --frame <t> --out f.png <folder>` saves one frame; each prints the path and exits, code 1 on failure |
| CLI and MCP | For agents: list shots, read and write comments, render a frame to look at, export. See below |
| Update | Check for Updates… in the toolbar (desktop) |

Moving a block on the picture is not here yet; change its coordinates in the shot file.

In Resolve: File > Import > Timeline for the `.fcpxml`, then import the `.srt` onto a subtitle track.

## Shot format

What the app reads and writes at the top of a shot. The full rules are in the akbun-explainer-figure skill.

```js
const CUE = [0, 3.5, 8, 15];   // start of each narration line, seconds
const LEN = 20;                // shot length, seconds
const SAY = [                  // optional: one narration line per CUE
  "정리하면 클라이언트 코드는 그대로입니다.",
  "...",
];

FIG.shot(LEN, t => {
  block(260, 470, 'Client', { state: 'on' });   // plain string literals can be edited from the picture
});
```

`figure.js` draws once at `?f=N` (frame N/30) for `render.sh` and `check.sh`, plays in real time without it, and waits at t=0 with `?paused`. The app loads shots with `?paused` and drives them. A shot must draw from `t` alone; then the live picture, `render.sh` and the export are the same frame.

[examples/shots](./workspace/examples/shots/) holds two complete shots.

## For agents: CLI and MCP

Both need node 22+ and nothing to install. Comment tools edit `comments.json` directly; `frame` and `export` run the desktop app headless, so it has to be installed (or `AKBUN_EDITHTMLVIDEO_BIN` set to its executable). Timing and text are edited in the shot HTML itself.

The CLI prints JSON:

```bash
node product/akbun-edithtmlvideo/workspace/cli/akbun-edithtmlvideo.mjs --help
```

| Command | Does |
|---|---|
| `info <dir>` | Shots in play order with `len`, `cue`, `say`; total length, comment count, exported files |
| `comments <dir>` | `comments.json` |
| `comment-add <dir> --shot s03.html --t 6.5 --body "…" [--rect x,y,w,h]` | Adds a comment |
| `comment-rm <dir> <id>` | Deletes one, for example once addressed |
| `frame <dir> --shot s03.html --t 6.5 [--out f.png]` | Renders one frame |
| `export <dir> [--fps 30]` | mp4, srt, fcpxml into `export/` |

Register the MCP server with Claude Code (use absolute paths):

```bash
claude mcp add akbun-edithtmlvideo -- node /path/to/portfolio/product/akbun-edithtmlvideo/workspace/mcp/server.mjs
```

Tools: `shots_info`, `list_comments`, `add_comment`, `delete_comment`, `render_frame` (returns the PNG as an image), `export_video`. The loop it is built for: list comments, change the shot HTML, `render_frame` at each comment's shot and `t` to check, delete the comments addressed, export.

## Directory layout

| Directory | Description |
|---|---|
| `workspace/src/` | The page, shared by both apps. `lib.js` reads and rewrites shot text; `bridge.js` is injected into each shot |
| `workspace/server.mjs` | The web app: serves the page and one shot folder, writes files, runs ffmpeg |
| `workspace/cli/` | CLI, and `ops.mjs` which the MCP server shares |
| `workspace/mcp/` | stdio MCP server |
| `workspace/src-tauri/` | The desktop app. `crates/core` holds the pure parts and their tests |
| `workspace/examples/` | Sample shots |
| `workspace/test/` | Page logic and MCP tests on plain node |
| `wiki/` | Notes the next agent reads before taking over |
| `knowledge/` | Decision records |
| `changelog/` | Release notes and how each version was built |

## Quick start

Both apps need ffmpeg on the machine for export.

```bash
brew install ffmpeg
```

On Windows: `winget install ffmpeg`.

Run the web app on the sample shots and open the printed URL:

```bash
cd product/akbun-edithtmlvideo/workspace && node server.mjs examples/shots
```

Run it on an episode:

```bash
node product/akbun-edithtmlvideo/workspace/server.mjs ~/Movies/explainer/<episode>/fig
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
