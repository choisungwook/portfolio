# Feature map

What a user can see and act on, by the name this wiki uses for it. Selectors are from `workspace/src/index.html`; timeline clips, lines, marks and the comment list are rendered by `workspace/src/app.js`.

| Name | Selector | What it does |
|---|---|---|
| Toolbar | `#toolbar` | Top bar |
| Open Folder | `#open-folder` | Picks a shot folder (desktop only) |
| Reload | `#reload` | Reads the shot files, order and comments again after they changed on disk |
| Folder path | `#folder` | The open shot folder |
| Tools | `#tools` | What a click on the picture does: Comment or Edit text |
| FPS | `#fps` | Export frame rate |
| Export | `#export` | Renders every shot into mp4, srt and fcpxml in `export/` |
| Fullscreen | `#fullscreen` | The stage alone on black, 16:9 kept. Also F |
| Check for Updates | `#check-updates` | Self update (desktop only) |
| Stage | `#stage` | The scaled shot and the overlay |
| Shot frames | `#shot-a`, `#shot-b` | The shot on screen (`.on`) and the next one loading behind it |
| Overlay | `#overlay` | Comment tool: drag to draw an area. Edit text tool: click a label. Shows comment boxes near the playhead and the picked text |
| Shot panel | `#shot-panel` | Name, Length `#shot-len`, and Lines `#lines` (start and SAY text per narration line) of the current shot |
| Text panel | `#text-panel` | The picked label's text. Save to HTML rewrites the shot file; Esc cancels |
| Comments panel | `#comments` | The comment form `#comment-form` and list `#comment-list`. Click a comment to jump to its shot and time; ✕ deletes it |
| Timeline bar | `#timeline-bar` | ◀ Move `#move-left`, Move ▶ `#move-right`, Duplicate `#duplicate`, Delete `#delete`, key hints, Zoom `#zoom` |
| Shot lane | `#lane-shots` | One `.clip` per shot. Drag to reorder, drag `.handle` to change the length, click to seek |
| Line lane | `#lane-lines` | One `.cue` per narration line, labelled with its SAY text. Drag to move its start, click to seek |
| Comment lane | `#lane-comments` | One `.mark` per comment |
| Playhead | `#playhead` | Current time on the timeline |
| Transport | `#transport` | Play `#play`, time `#time` (shot and sequence) |
| Status | `#status` | Shot count, save and export results. Output names are links that reveal the file |
| Export progress | `#progress`, `#cancel-export` | Shown while exporting |

## Keys

| Key | Does |
|---|---|
| → or Space | Starts the shot on screen if it has not run since it was shown, otherwise plays the next shot |
| ← | Plays the previous shot |
| R | Replays the shot on screen |
| K | Pauses or resumes |
| F | Fullscreen |

## Checking the page

Run the web app (see [development.md](development.md)) and open it in the built-in browser. A plain static server is not enough, because the shots and `/api/*` come from `server.mjs`.
