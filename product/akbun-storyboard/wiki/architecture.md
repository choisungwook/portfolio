# Architecture

## Process structure

One core crate over one SQLite file, reached four ways. Each opens the database itself; there is no daemon the others depend on, so an agent works whether or not the app is open.

| Started as | What runs | Talks to |
|---|---|---|
| The app, no arguments | A window, and the `serve` server inside the same process | Its own webview, over `http://127.0.0.1:4780` (a free port if that is taken) |
| `serve` | `tiny_http` server | A browser, also on another device |
| `mcp` | JSON-RPC 2.0 over stdio, newline delimited | MCP clients (Claude, Codex, Gemini) |
| `<operation>` | One operation, JSON to stdout | Shell, agents without MCP |

The app binary accepts every command of the standalone binary, because its `main` hands arguments to the core crate. `~/.local/bin/akbun-storyboard` is a link to it. SQLite runs in WAL mode with a 5 second busy timeout, so the app and an agent's process can write at the same time.

## Source layout

| File | Role |
|---|---|
| `src/lib.rs` | `cli(args)`: argument parsing, `key=value` and JSON input, data folder. `src/main.rs` only calls it |
| `src/store.rs` | Schema, generic add/update/delete over entity specs, project tree, card positions, skill import/export, project save/load, media files, settings, disk usage |
| `src/render.rs` | Text exports: full Markdown, narration script, shot list CSV, video generation list, YouTube upload text |
| `src/ops.rs` | The operation registry: names, descriptions, JSON schemas, dispatch |
| `src/mcp.rs` | MCP `initialize`, `tools/list`, `tools/call`, server instructions |
| `src/web.rs` | Routes, static files (`include_str!`), token and host checks |
| `src/install.rs` | The command link, the agent skill files, and the status Connect AI shows |
| `web/board.js` | Board geometry and preview timing without the DOM: connectors, drop targets, bounds, keyframe interpolation. Tested with node |
| `web/app.js`, `index.html`, `style.css` | The board page. Plain JS, compiled into the binary |
| `desktop/src-tauri/src/app.rs` | The window: menu, updater, downloads, links, and the setup on first launch |
| `skill/akbun-storyboard/SKILL.md` | Agent playbook, compiled in (`ops::SKILL`) |

`Cargo.toml` is a workspace of the core and `desktop/src-tauri`, with the core as the only default member. `cargo test` therefore never builds Tauri, and Linux needs no webview packages.

## Operation registry

`ops::list()` is the single surface. The web UI calls `POST /api/op/<name>`, MCP lists the same entries as tools, and the CLI accepts the same names. Entity ops (`<entity>_add`, `_update`, `_delete`) are generated from the column specs in `store.rs`, so adding a column to an `Entity` adds it to the UI API, MCP schema and CLI at once. Custom ops cover reads (`project_get`, `project_list`, `keyframe_list`, `comment_list`, `idea_list`, `sheet_list`, `scene_brief`), sheets in scenes (`sheet_link`, `sheet_unlink`), files (`project_import/export/save/load`, `media_add`, `media_view`), storage (`settings_get/update`, `storage_info`, `media_gc`), the board (`board_get`, `board_arrange`, `board_show`), and `project_render` (Markdown, narration, CSV, video generation list, YouTube upload text). MCP and the CLI return `project_render` text raw instead of JSON-wrapped, so an agent reads it as a document.

## Data model

| Table | Holds | Notes |
|---|---|---|
| `projects` | Title, message, audience, intent, genre, status, production rules, motion style, answer and reaction scene | `production` and `reaction` are JSON text |
| `parts` | Ordered sections of a project | Scenes refer to a part by `key`, not id, matching the skill format |
| `scenes` | Ordered cuts: duration, shot, move, source, description, narration, voice, sketch prompt, beats, sfx, record, AI prompt, image, status, `x`, `y` | `beats` and `sfx` are JSON. Number and start time are computed, never stored |
| `keyframes` | One row per scene and relative second, with image, prompt, action, camera, caption and sound | Sorted by `at`. SQLite checks the scene duration and image owner on writes. Reducing a duration cannot strand a frame |
| `music` | `type` bgm or sfx, scene range, track, mood, genre, bpm, prompts | Ranges use scene numbers (position), like the skill format |
| `ideas` | Notes with optional image, per project or inbox (`project_id` null), `x`, `y`, `w` | Notes and reference pictures on the board |
| `comments` | On a scene or the project, with author and resolved flag | The review channel between person and agents |
| `sheets` | `type` (character, prop, place, effect), name, fixed look, what to avoid, note, status | Ordered per project. `sheet_add` also creates the usual empty cells for the type (`default_cells`) |
| `cells` | One picture of a sheet: section, name, prompt, image | A row without an image is a picture still missing. `media_id` has no `ON DELETE` on purpose, see below |
| `scene_sheets` | Which sheets appear in which scenes | Both sides cascade |
| `media` | Image metadata; the file is `<media_root>/<id>.<ext>` | Extension comes from magic bytes; only png, jpg, gif, webp, heic |
| `settings` | `media_root`, `show` | Empty `media_root` means `<data>/media`. `show` is the last `board_show` request |
| `rev` | One counter | Triggers on every table bump it; the page polls `/api/rev` |

Ordered tables use a `pos` column renumbered on move. Deleting a project cascades to its rows; images nothing uses any more are deleted with it (`USED_MEDIA` in `store.rs` lists every use), and so is the old file when a scene's image is replaced.

## Key flows

- Live edits: an agent writes through MCP or the CLI, triggers bump `rev`, the page's 2 second poll sees a new value and reloads the project. A card or panel with a focused input is not re-rendered until focus leaves, and nothing is redrawn during a drag. Unchanged cards keep their DOM element.
- Board positions: `x` and `y` are null until someone moves a card. `project_get` fills nulls on read (`place` in `store.rs`) with rows of five in play order and says so in `board: "auto"`. Placing one scene, from any surface, first stores every displayed position (`board_pin`), so the other cards stay put, and `board` becomes `"free"`. Placing a note stores the notes only. `board_arrange` without items sets everything back to null. `board_get` returns the layout with estimated note heights, since only the page lays out text. Backups keep the stored nulls.
- `board_show` writes a numbered request into `settings`. `/api/rev` returns it, and a page that has not seen the number selects the scene or note and moves the view, or opens the sheet.
- Drawing a scene: `scene_brief` joins the scene with its sheets, splitting cells into `references` (with file paths) and `missing`. The app makes no pictures; an agent draws them and stores them with `media_add`.
- Older versions on the same data: a version before 0.5.0 does not know `cells`, so its `media_gc` would delete sheet pictures. The plain foreign key makes that delete fail instead.
- First launch: from an Applications folder only, `install::link_cli` replaces a missing, dangling or older akbun-storyboard at `~/.local/bin` with a link to the app binary and leaves any other program alone. `refresh_skill` rewrites skill files that are already installed and never adds one.
- Timing and compatibility. Scene moves preserve local keyframe times. Backups use `akbun-storyboard/4` for a vertical board; a wide one uses `/3` if a sheet exists, `/2` if a keyframe exists and `/1` otherwise, so an older app refuses only what it would lose. The loader accepts all four and assigns each frame to its newly created scene. The skill format omits keyframes and sheets. See the [timing decision](../knowledge/decisions/2026-12-scene-keyframes.md).
- Skill import: `project_import` maps `cuts` to scenes (`desc` to `description`, `answer_cut` to `answer_scene`) and attaches `sketches/cut_NN.png`. `project_export` reverses it; the two are tested to round-trip a real skill output exactly. Sound effect items are not exported because the skill format has no such list.
- Project save/load: `project_bundle` builds `project.json` (the full `project_get` tree plus a map from old media id to file name) and `media/<file>`. It is written as a zip (`GET /api/export?format=zip`, or `project_save` with a `.zip` path; images stored, JSON deflated) or as a folder. Loading reads entries by exact name, never extracting, so crafted paths cannot escape; it re-creates rows with new ids, remaps scene, sheet and media references, and deletes the image files it wrote if the transaction rolls back.
- Images: the page POSTs the raw file to `/api/media?name=&project_id=`; MCP and CLI use `media_add` with a path or base64. `media_view` over MCP returns the picture when it is 1 MB or less and the path otherwise.

## Security

- The app and `serve` bind 127.0.0.1 by default and reject Host headers other than localhost, so a DNS rebinding page cannot reach the API.
- The Host check compares the name without its port exactly, so `localhost.attacker.example` or `127.0.0.1.nip.io` do not pass.
- Every POST needs an `X-Storyboard` header. A cross-site form cannot set it without a CORS preflight, which the server never answers.
- `--host` other than loopback switches to token mode: the first URL carries a random token that becomes an HttpOnly cookie; requests without it get 403.
- The page has no access to Tauri commands (`capabilities/default.json` grants none). It is served over HTTP and shows text and images from agents and imported files, so everything native (menu, updater, saving downloads, opening links) is decided in Rust.
- Updates are accepted only with a signature that matches the public key in `tauri.conf.json`.
