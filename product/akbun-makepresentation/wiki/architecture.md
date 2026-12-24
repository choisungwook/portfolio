# Architecture

## Process structure

Each document runs in its own OS process with two app sides, one JSON model between them, plus an optional external AI process. Settings and AI sessions belong to the document profile. Opening another file spawns the same executable with a file argument and leaves the current editor intact, with one exception: a window that shows no file adopts the file itself. `adopt_document` swaps the process's profile for the file's profile, the page loads the deck, reloads settings and restarts the App Server, and no second window appears. On macOS a double-clicked file arrives as an `Opened` run event rather than an argument; before the page has asked for its startup document that file simply becomes the startup document, afterwards the event is forwarded to the page, which applies the same rule ([decision](../knowledge/decisions/2026-09-document-process-and-profile-isolation.md)).

- **The page** (`workspace/src/`): plain HTML/CSS/JS served straight from disk, no bundler. It owns the deck in memory, draws it as SVG, and handles every interaction: tools, selection, resize handles, text editing, the property panel, thumbnails, presentation mode.
- **Rust** (`workspace/src-tauri/`): everything that touches the file system and child processes. The deck store lives in `makepresentation-deck`; the Codex process and AI session store are shared with makevideo through the repository-level `akbun-ai` crate. Neither depends on Tauri or a webview, and the Tauri modules are thin shims over them.
- **Codex App Server**: an optional `codex app-server --listen stdio://` child process discovered from the user's installation. It reuses the Codex CLI ChatGPT login; no executable or credential is copied into the app.

## The deck model

One JSON object, identical on both sides (serde mirrors it in Rust):

```json
{ "slideWidth": 1920, "slideHeight": 1080, "slides": [ { "background": "#ffffff", "notes": "", "shapes": [ {
  "kind": "rect | ellipse | callout | line | arrow | pen | text | image | code",
  "x": 0, "y": 0, "w": 0, "h": 0,
  "points": [[0, 0]],
  "stroke": "#1a1a1a", "strokeWidth": 2, "dash": "solid | dash | dot",
  "fill": "none | #rrggbb",
  "text": "", "fontSize": 24, "textColor": "#1a1a1a", "fontFamily": "Helvetica",
  "bold": false, "italic": false, "underline": false,
  "textAlign": "left | center | right", "verticalAlign": "top | center | bottom",
  "rotation": 0,
  "arrowStart": "none | triangle | arrow | oval | diamond",
  "arrowEnd": "none | triangle | arrow | oval | diamond",
  "comment": "",
  "animation": { "effect": "appear | fade | fly | zoom", "order": 1, "duration": 500, "from": "left | right | top | bottom" }
} ] } ] }
```

`background` belongs to the slide rather than to a page-sized shape, so the one control that changes it cannot touch a shape and the background cannot be selected or dragged ([decision](../knowledge/decisions/2026-11-inspector-follows-selection.md)). A slide with no `background` is white, which is what a deck saved before the field existed deserializes to.

`notes` is plain text, one paragraph per line, and is omitted from the JSON when empty. It is written as a notes page only for slides that have notes, so a deck without notes produces the same package as before the field existed ([decision](../knowledge/decisions/2026-09-speaker-notes-are-notes-pages.md)).

`comment` is one plain-text note per shape. The page shows it as a badge drawn by `renderCanvas` only, never through `renderSlideSvg`, so thumbnails, presentation mode, PDF/PNG export and the AI picture never carry it. It is written as a standard presentation comment (`pptx/comments.rs`) and matched back to a shape by its top-left position on open ([decision](../knowledge/decisions/2026-11-comments-belong-to-shapes.md)).

`animation` is optional: one entrance effect and the click (`order`, from 1) it plays on. Presentation mode keeps `presentView.build`, the clicks played on the current slide; `renderSlideSvg` with `build` leaves out later shapes and wraps the ones of that click in `<g data-enter>`, and `renderPresent` animates those with `element.animate` because the CSP blocks style attributes. The canvas, thumbnails and exports draw without `build`, so every shape shows. Saved as the slide's `p:timing` (`pptx/timing.rs`); on open only entrance effects are kept and matched to shapes by `spTgt spid` = `cNvPr id` ([decision](../knowledge/decisions/2026-11-entrance-animations-are-p-timing.md)).

`fontFamily` is one plain family name, not a CSS stack, so it maps straight onto the pptx `a:latin` typeface and survives a round trip unchanged. A generic fallback is appended when the SVG is drawn.

`arrowStart` and `arrowEnd` use the pptx `a:headEnd`/`a:tailEnd` type names, so a round trip is a rename. Every linear shape names its ends this way, the freehand pen included; there is no separate boolean for the pen ([decision](../knowledge/decisions/2026-08-one-end-model-for-every-stroke.md)).

`rotation` is degrees about the centre of the shape's box, applied as a render transform so x/y/w/h never move. pptx stores the same angle in `a:xfrm rot` at 1/60000 degree ([decision](../knowledge/decisions/2026-08-rotation-is-a-render-transform.md)).

Coordinates are pixels in the deck's slideWidth and slideHeight coordinate space, which defaults to 1920x1080. Boxy shapes use x/y/w/h; lines run from (x,y) to (x+w,y+h) so w and h may be negative; the pen keeps absolute points and ignores the box. pptx EMU is exactly 9525 per pixel, so conversion is one multiply.

## Page files

`workspace/src/` keeps stable entry points at the top level and groups the large editor and page-controller implementations by change reason. There is no bundler, so `index.html` loads these files in dependency order.

```text
src/
  editor.js
  editor/
    constants.js
    shapes.js
    geometry.js
    deck.js
    presets.js
    svg.js
    utils.js
    matte.js
  renderer.js
  renderer/
    render.js
    history.js
    canvas.js
    text.js
    presets.js
    code.js
    guidelines.js
    slide-size.js
    settings.js
    clipboard.js
    context-menu.js
    properties.js
    slides.js
    files.js
    presentation.js
    comments.js
    background-removal.js
  settings.js
  api.js
  ai.js
  ai/
    styles.js
    prompt.js
  ai-panel.js
```

- `editor.js` — facade that preserves the `slidesLib` browser and CommonJS API.
- `editor/` — pure model code split into constants, shape data, geometry, deck operations, presets, SVG output, background removal on raw pixels (`matte.js`), and small UI-independent utilities. Each file registers one browser namespace and also supports `require`, so Node tests use the same implementation.
- `renderer/render.js` — page state, DOM references, selection overlays, canvas, thumbnails, and property-panel rendering.
- `renderer/` — interactions and workflows split by feature. The files intentionally share the existing page scope and run in the order declared by `index.html`.
- `renderer.js` — menu commands, AI panel integration, and application initialization.
- `settings.js` — settings defaults, validation, legacy preset migration normalization, and guideline geometry.
- `api.js` — the only bridge to the OS: native dialogs, filesystem commands, and the updater. Falls back to no-ops in a plain browser.
- `ai.js` — facade over the AI helpers: session normalization, capacity checks, the slide output schema, and validated slide patch application.
- `ai/styles.js` — the diagram layouts and colour palettes the slide mode offers, as pure data plus the functions that turn a choice into prompt lines.
- `ai/prompt.js` — what the model is told: the slide digest, the quick-chip definitions, and the single place a turn's text is assembled.
- `ai-panel.js` — App Server JSON-RPC, streaming turns, the Inspector/AI panel switch, and the local conversation UI.

## IPC surface

Filesystem access stays behind narrow commands. Deck and export paths come from native dialogs; the settings commands resolve the app data directory inside Tauri.

| Command | In | Out |
|---|---|---|
| `initial_document`, `adopt_document`, `launch_document` | optional path | startup path, this window's new document, or separate app process |
| `write_shape_clipboard`, `read_shape_clipboard` | PNG, text, object JSON | system clipboard / editable object JSON |
| `open_deck` | path | Deck; records the file's disk fingerprint as the state the page is based on |
| `save_deck` | path, Deck | `true` when written; `false` when the file changed on disk since it was opened or last saved, in which case nothing is written |
| `acknowledge_disk_change` | — | — (adopts the current disk fingerprint, so the next save overwrites) |
| event `document-changed-on-disk` | — | emitted to the page when another program rewrote the open file |
| `export_pdf` | path, pages `[{dataUrl, width, height}]` | — |
| `save_png` | path, PNG data URL | — |
| `list_system_fonts` | — | font family names |
| `load_settings` | — | settings JSON or null |
| `save_settings` | settings JSON | — |
| `ai_start_server`, `ai_send_rpc`, `ai_stop_server` | App Server lifecycle and JSON-RPC | server info or events |
| `ai_list_sessions`, `ai_load_session`, `ai_save_session`, `ai_delete_session` | app-owned session JSON | summaries, session, or size |
| `ai_attach_image`, `ai_copy_image` | validated generated/saved image paths | saved image metadata or file copy |
| `ai_save_slide_image` | image id, PNG data URL | path of the rendered slide handed to the next turn |

## Key flows

**Save**: page hands the deck JSON to `save_deck`; the deck crate writes a zip with the OOXML parts (presentation, one master, one blank layout, one theme, one part per slide) from string templates. Slides with notes add a notes page each, plus one notes master with its own theme (`pptx/notes.rs`); opening reads the notes page's body placeholder back into `notes`. Slides with commented shapes add a comments part each plus one `commentAuthors.xml` with a fixed neutral author (`pptx/comments.rs`); a deck without comments writes neither. Opening skips a comments part that does not parse.

**Open**: colour attributes are accepted only as six hex digits (`hex_color` in `read/xml.rs`; anything else reads as absent), and the page runs `sanitizeDeck` on the deck it receives before use, because the SVG builders write colours and enum strings into attributes ([decision](../knowledge/decisions/2026-11-opened-decks-are-validated-at-the-boundary.md)). The deck crate follows each slide's layout, master and theme relationships, then walks those parts with a pull parser. It keeps preset rects/ellipses/lines, custom-geometry paths (read back as pen), text boxes, pictures (read into the deck as data URLs), flattened groups, and visible master/layout artwork. Theme colors (schemeClr plus lumMod/lumOff/shade/tint) resolve through the matching theme and master clrMap. Placeholders inherit their box and text style from the layout, master and master text styles. A non-white solid slide/layout/master background becomes the slide's `background`, while a background picture stays a page-sized image shape, and foreign page sizes (4:3, portrait, custom) keep their own pixel coordinate space. Rotation on any shape, picture crop, plus text alignment and emphasis (bold, italic, underline) survive save/open round trips. A rect or an ellipse that names no `algn` or `anchor` is read as centred, because that is where this editor writes text inside a shape, and the alternative was that text typed into an opened shape landed somewhere no shape drawn here would put it. Other presets become their bounding rectangle; unsupported tables are skipped. Once the deck is in the page, every text box grows to hold the lines its text wraps into here, because PowerPoint measured the box with its own font metrics and this editor wraps by an estimate ([decision](../knowledge/decisions/2026-09-text-boxes-are-as-tall-as-their-text.md)).

**External changes**: Rust keeps one tracker, the open path plus the fingerprint (modified time, length) the in-memory deck is based on, in `makepresentation-desktop`. `save_deck` compares the disk fingerprint with it and writes nothing if they differ (returns `false`); otherwise it writes a temp file in the same directory and renames it over the target, so a reader never sees half a zip. A background thread stats the path every second and emits `document-changed-on-disk` once per change, after the fingerprint held still for one tick; a missing file is ignored. The page's `syncFromDisk` (`renderer/files.js`) waits out drags and text editing, asks first when the deck has unsaved edits (declining calls `acknowledge_disk_change`), then reloads through the same pipeline as opening and calls `adoptExternalDeck`, which makes the reload one undo step. A refused save marks the deck dirty and takes the same path; keeping the local version saves it right away, so a future autosave inherits the check ([decision](../knowledge/decisions/2026-11-saves-are-conditional-on-the-disk-fingerprint.md)).

**PDF export**: the page rasterizes each slide (SVG string → blob URL → Image → 1920x1080 canvas → JPEG data URL) and `export_pdf` wraps the JPEGs into PDF pages by hand — JPEG is a native PDF filter, so no PDF library is involved.

**Presentation mode**: a fullscreen overlay that renders the same slide SVG. `presentKey` in `renderer/presentation.js` gets every key while presenting, so no editor shortcut can fire behind the audience. Blank screen, laser, typed slide number and the overview grid live in `presentView`, which is view state only and starts fresh on every entry. Speaker notes are not shown here; a separate presenter window is tracked as its own issue.

## CLI and MCP

`src-tauri/crates/deck/src/bin/makepresentation-cli.rs` reads and writes decks with the same crate the app uses (`summary`, `read`, `write`, `animate`). `workspace/mcp/server.mjs` is a stdio MCP server over that binary; `render_slide` draws with `src/editor.js` and rasterizes with Quick Look on macOS ([decision](../knowledge/decisions/2026-11-cli-and-mcp-over-the-deck-crate.md)). Neither needs the app running.

## AI integration

The app starts the user's Codex App Server over JSONL stdio, initializes it, and accepts only an `account/read` result whose type is `chatgpt`. API key authentication is intentionally unavailable. CLI logout therefore disables new AI turns without coupling Codex's own conversation history to this app.

Every live App Server thread is ephemeral. Before starting it, the page disables configured MCP servers, plugins, apps, web search, shell tools, hooks, memories and multi-agent tools for that thread. Each turn uses `approvalPolicy: never`, the app AI runtime as its only writable root, and command network access off.

The app owns the durable conversation instead:

- Stored under the Tauri app data directory at `profiles/<profile-id>/ai/sessions/<session-id>/`.
- Maximum three session directories and 128 MiB per session including images.
- A closed or restored session is read-only; continuing requires a new conversation.
- A stopped turn keeps the received delta text and stores the assistant message as stopped.
- Codex-generated images are copied from its generated-images directory into the session before display. Deleting the session removes its images.
- A generated image is inserted into the current slide as soon as it arrives, through the same path a paste takes, so Cmd+Z removes it. The image card keeps its Insert button for putting the same image on another slide.
- Slide mode validates structured operations and inserts a changed clone immediately after the source slide, preserving the original.

### What the model is told about a slide

The model never sees the deck file, so everything it knows arrives in the turn. Three things go with every slide-mode request ([decision](../knowledge/decisions/2026-08-the-model-is-told-what-the-slide-is.md)):

- **A measured reading.** `ai/prompt.js` states the canvas size and origin, the background, the guideline zones, and then every shape with its index, its resolved bounding box, its stroke and fill, and its text. The index is named as the z-order, because that is what an update operation addresses. Image pixels are never included, only the note that the app keeps them.
- **Findings.** Overlaps, shapes outside the canvas, edges within 12px of alignment, sibling shapes within 16px of a shared size, and more than three font sizes are computed in JavaScript and listed. These are the observations a model reading raw coordinates gets wrong, and they are exactly what a tidy-up request is about.
- **A rendered picture.** The page rasterizes the slide, `ai_save_slide_image` stores it in the AI runtime directory, and the turn attaches it as `localImage`. It is turn input, not conversation content, so it lives outside every session directory and never counts against the 128 MiB budget. The four most recent are kept. An App Server that rejects image input makes the turn fall back to text; the reading alone still works.

### Quick chips and diagram style

The chip row above the composer holds request modifiers, filtered to the current mode. Image mode never receives the measured reading, but its icon chip asks for the slide's words: `composeTurn` then lists the text of every non-code shape so the model can draw a symbol for what the slide says. A chip is a toggle: clicking one leaves the textarea untouched and only reaches the model at send time, when `composeTurn` assembles the mode rules, the active chips' instructions, the slide reading, the diagram style and the user's text into one turn. Chips stay on across sends, because "draw it, then tidy it, then tidy it again" is one intent held over three turns.

The two slide chips ask for a diagram style, which is a layout and a palette chosen independently: six layouts, each of which writes concrete pixel coordinates derived from the live guideline zone, and ten palettes, each a complete set of `#rrggbb` values. Colours must be literal hex because that is the only form the slide output schema accepts.

### When a patch is rejected

`parseSlidePatch` returns a reason, not just null. A rejected answer buys exactly one retry, which repeats the request with that reason attached; a second failure shows the reason to the user instead of "the slide response was invalid". Sending the same prompt again without the reason buys the same answer.

See [the AI session decision](../knowledge/decisions/2026-08-ai-sessions-are-app-owned.md).

## Text editing

Editing runs in a textarea laid over the slide, styled to match the glyphs it hides. Two things about it are load-bearing.

The press that opens it is detected in `pointerdown` — two presses on the same shape within 400 ms — and not from a `dblclick` event. The browser never reports one here: `pointerup` redraws the canvas from the model, so `mouseup` could land on a different element than the one that took `mousedown`, and a click needs both. Shape groups now persist across renders, but handlers still must not depend on that. Relying on `dblclick` meant text boxes could not be reopened at all.

That press also calls `preventDefault`, which is what keeps the focus the overlay is about to take. Without it the press hands focus back to the page, and then every keystroke reaches the global shortcuts: Backspace deletes the box being typed into, letters switch tools. The document handler carries the same rule as a backstop — while `editingIndex` is set, the keyboard belongs to the overlay — and `commitTextEdit` tolerates a shape that is already gone, since reading through it took the whole page down.

## Rendering rule

Every mutation goes through the model and the page redraws from it (`renderAll`). The redraw is a patch, not a rebuild, but the model stays the only source: each piece of DOM is a pure function of the model, so the canvas, thumbnails and property panel can never drift apart ([decision](../knowledge/decisions/2026-11-canvas-patches-only-changed-shapes.md)).

`#canvas` holds three persistent groups that `renderCanvas` creates on first use and recreates if anything wiped them: `#layer-under` (halos of selected lines, which must sit under the shapes), `#layer-shapes` (one `g[data-i]` per shape, array order is z order) and `#layer-over` (slide number, guidelines, snap guides, crop overlay, selection boxes and handles, comment badges, marquee). The two overlay layers are rewritten only when their markup string changed. A shape's `g` is rewritten only when its key changed, where the key is the shape's JSON with an image `src` summarised as length plus its first and last 32 characters, plus `hideText` and the on-screen scale the hit and hover outlines depend on. Selection and lock are not part of that markup: `sel` and `data-locked` are toggled on the existing `g` on every render, so changing the selection never re-parses a bitmap.

Pointer moves update the model synchronously but call `scheduleCanvasRender`, which draws at most once per animation frame; `renderCanvas` cancels a pending frame, so `pointerup` and every direct call still render synchronously. Thumbnails follow the same rule: `renderThumbs` keeps the `.thumb` elements by position and re-assigns a thumbnail's svg only when that slide's key changed, while the active and selected classes are refreshed every time.

## Undo history

`markDirty` is the one hook every mutation already passes through, so history hangs off it rather than off each call site. It pushes the deck as it stood at the previous commit onto a past stack and takes a fresh snapshot; undo and redo move whole-deck clones between the two stacks. Snapshots are `structuredClone` of the whole deck, which is cheap at this scale — a deck is a few hundred small objects.

Opening a file or starting a new deck clears both stacks, because a history that reaches back across a different document has nothing sensible to restore.

## Zoom

Native View accelerators forward Cmd+=, Cmd+- and Cmd+0 to the current editor. The page also handles Cmd++ and the same shortcuts in text fields.

Zoom is a view setting: it lives in `state`, not in the deck, and nothing about the model changes with it. The stage is a scroller wrapping the slide, and zoom is one CSS variable multiplying the fitted width, so the browser does the scaling and scrollbars appear on their own once the slide outgrows the window.

Its control is the zoom menu in the toolbar. Slide numbers are toggled from the Slides menu, away from the drawing tools.

Nothing else has to know. Pointer positions come from `getBoundingClientRect`, which already reports the zoomed box, so clicks map onto slide coordinates at any zoom. The one exception is the overlay textarea, placed in screen pixels: zooming while a text box is open would strand it, so a zoom commits the edit first.

## Slide numbers

The number is an ordinary text shape from `slideNumberShape`, not a special case in the renderer. That way it draws, rasterizes for the pdf, and exports to pptx through the paths that already exist.

It lives outside `slide().shapes` while editing, so it cannot be selected or dragged. A .pptx has nowhere to record "show slide numbers", so saving bakes a real text box into each slide and opening a file starts with the toggle off.

## App settings

The Tauri shell reads and writes `profiles/<profile-id>/settings.json` in the app data directory. A hash of the canonical document path maps to a profile UUID; an exclusive file lock forks the profile if the same document is already open. Save As preserves a separate snapshot for the old path and associates the active profile with the new path. The page validates the JSON and keeps guideline visibility, guideline margins, custom presets and whether the Inspector is shown there. Guideline margins are stored as pixels while the last px/cm display unit is stored alongside them.

Older versions stored custom presets in localStorage. When no settings file exists, the page imports that list, writes `settings.json`, and removes the old key only after the new file is saved.
