# The IPC surface

- 명령은 commands.rs에 위치. CLI와 MCP의 소켓 메서드는 mcp.rs, 원본 표본 프레임은 sampling.rs
- 페이지에서 경로를 선택한 뒤 Rust에 전달하며 command 안에서 native dialog를 열지 않음

| Command | What it does |
|---|---|
| `bootstrap` | Settings, app version, config dir, and where ffmpeg and ffprobe were found |
| `save_settings` | Persists, applies the window theme, returns a fresh bootstrap |
| `import_assets` | Filters by extension, grants the asset protocol scope, probes with ffprobe. Changes no state |
| `edit_state` | The open document: the project, the revision, and whether there is anything to undo |
| `edit_apply` | Applies a list of commands as one undo step and returns the new state |
| `edit_undo` / `edit_redo` | One step either way |
| `describe_asset` | What a media element measured a file to be. Not an edit, so not undoable |
| `new_document` | Starts again on an empty timeline |
| `open_project` / `save_project` | Reads and writes the project file; opening re-grants the scope for every asset |
| `preview_frame` | One composited frame of the open document, for the media element fallback |
| `playback_attach` | Starts the native monitor on a view, or says why it could not |
| `playback_release` | Takes it down |
| `playback_play` / `playback_pause` / `playback_seek` | The transport |
| `playback_place` / `playback_visible` | Where the view is, and whether it is shown |
| `playback_redraw` | The timeline changed under a stopped playhead |
| `playback_status` | Where the playhead is, and what the monitor has drawn |
| `queue_render`, `queue_start`, `queue_remove`, `render_queue` | Add a copy of the edit to the render queue, run it, take a job out, list it. Every change emits `render:queue` with the whole list; the running job emits `render:progress` and one `render:done` |
| `youtube_connect`, `youtube_upload` | Start a browser sign in or a resumable upload on a thread and return at once; the outcome arrives as `youtube:connected` or `youtube:progress` then `youtube:done`. The other `youtube_*` commands return the channel list without tokens. See [youtube.md](./youtube.md) |
| `cancel_render` | Kills the running ffmpeg |

## Document ownership

`edit_apply` sends commands and `preview_frame` and `queue_render` send neither a project nor a timeline. There is one copy of the edit, in `AppState.document`, and everything reads that. The [edit model record](../../adr/2026-08-edit-model-in-rust.md) has the reasoning; the practical effect is that the compositor decides what to decode by reading the timeline rather than by being handed a snapshot taken when somebody pressed a button.

A render job takes its own copy when it is added, because the app stays editable while it waits and runs. When it finishes, `render:done` carries `edited` if the revision moved since the copy, which `render_status` passes on to the CLI and MCP.

## No frame crosses this boundary

`preview_frame` is the exception and it is why it only answers when the playhead
has stopped: the frame is raw RGBA and at 1080p that is 8 MB a call.

The native monitor does not use it. Its picture goes from the frame source to
the compositor to the window's own surface, and what crosses here is a transport
command one way and a position the other. At 1080p30 the copying the other route
needs is about 250 MB a second, which is more than the whole real time budget.

The position is **polled** on the page's animation frame rather than pushed. An
event per frame is the same traffic in a smaller package, and the page only
needs the playhead often enough to draw it.

## The asset protocol

Local media cannot be loaded with `file://`. It goes through `convertFileSrc()` and the asset protocol, which needs all four of: the `protocol-asset` cargo feature, `assetProtocol.enable`, `img-src` **and** `media-src` in the CSP, and a runtime scope grant.

The scope grant lives in memory only. Every path is granted per file in `import_assets` and again in `open_project`, because a project opened in a new run has granted nothing and every preview would be blank with no error anywhere.

## Key flows

**Dropping files from Finder.** Tauri intercepts the OS drop, so HTML5 drop events never fire for external files. `onDragDropEvent` gives paths and a position in *physical* pixels; the page divides by `devicePixelRatio` and asks `elementFromPoint` which lane it landed on. Tauri has been known to deliver one drop as two events, so `api.js` drops a repeat of the same paths within 400 ms — otherwise every clip would be added twice.

**Dragging inside the page.** Asset panel to lane uses HTML5 drag and drop. Moving and trimming clips uses pointer events instead, because they need live feedback: the drag updates only the element's style, and one command goes over on release.

**A file ffprobe could not measure** comes back with `durationMs: 0`. The page fills it in from the media element's `loadedmetadata` through `describe_asset`, so the app works with no ffmpeg installed right up to the point of rendering. That is not an edit and does not go on the undo stack — but if the file turns out to be shorter than the five seconds a clip of it was cut to, the clips are pulled back and the history is dropped with them, because the states it holds were cut against a length that was never true.
