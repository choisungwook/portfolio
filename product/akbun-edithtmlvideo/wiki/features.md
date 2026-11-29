# Feature map

What a user can see and act on, by the name this wiki uses for it. Selectors are from `workspace/src/index.html`; the comment list and boxes are rendered by `workspace/src/app.js`.

| Name | Selector | What it does |
|---|---|---|
| Toolbar | `#toolbar` | Top bar |
| Open Folder | `#open-folder` | Picks a scene folder (desktop only) |
| Reload | `#reload` | Loads the scene and comments again after the files changed |
| Folder path | `#folder` | The open scene folder |
| FPS | `#fps` | Export frame rate |
| Export | `#export` | Renders mp4, srt and fcpxml into `export/` |
| Check for Updates | `#check-updates` | Self update (desktop only) |
| Stage | `#stage` | The scaled scene and the comment overlay |
| Scene | `#scene` | The scene iframe |
| Overlay | `#overlay` | Drag here to draw a comment area; shows boxes of comments near the playhead |
| Comments panel | `#comments` | The comment form and list |
| Comment form | `#comment-form` | Text for the area just drawn. Cmd/Ctrl+Enter saves, Esc cancels |
| Comment list | `#comment-list` | Click to jump to a comment; ✕ deletes it |
| Transport | `#transport` | Play `#play`, seek bar `#seek`, time `#time` |
| Status | `#status` | Scene info, save and export results. Output names are links that reveal the file |
| Export progress | `#progress`, `#cancel-export` | Shown while exporting |

## Checking the page

Run the web app (see [development.md](development.md)) and open it in the built-in browser. A plain static server is not enough, because the scene and `/api/*` come from `server.mjs`.
