# akbun-makepresentation

Desktop slide deck editor for the slides actually used in blog posts and talks: a 16:9 canvas, a handful of shapes, text, pptx open/save, pdf export, and a presentation mode. Built on Tauri with a plain HTML/JS page, so there is no build step.

## What it does

- Open each file in a separate app process, with independent settings, undo history and AI conversations. A window that shows no file takes the file being opened instead of spawning a second window
- Find text and code across all slides with Cmd+F, then jump to the matching object
- Slides: add, delete, duplicate, switch, reorder by drag or by Cmd+Up/Down, thumbnail panel
- Per-slide background color from the Inspector's Slide section (shown when nothing is selected), with presets, a custom color and apply-to-all
- The Inspector header names the selection and holds Duplicate, Lock/Unlock and Delete; the toolbar holds tools only, plus the Insert menu (image, code block, preset), a zoom menu and an Inspector toggle that is remembered between launches
- The toolbar shows the open file's name and whether it has unsaved changes
- Shapes: rectangle, ellipse, speech bubble, line, arrow, freehand pen, from one Shapes popover
- Table: pick up to 8 columns by 6 rows from the toolbar; the cells are one group of editable rectangles
- Text boxes with font family, size, color, bold, italic, underline and alignment. A text box is as tall as its wrapped text: resizing sets the width and the height follows
- Slides → Font for all slides… changes the font family of every text box and every shape text in the deck at once
- Text written inside a rectangle, ellipse or speech bubble, centered, with the same font controls
- Per-shape line color, width, style (solid/dashed/dotted) and fill
- Right-click Lock/Unlock: keep selection while preventing object edits, including moves and style changes
- Settings → General: new-object fill, text color, borders (including none), arrowhead defaults, and whether Export PNG drops the slide background for a transparent image
- Editable code blocks fit their source and keep the frame and text in proportion when resized
- Multi-object group and ungroup from the right-click menu or the panel, with grouped move and duplicate
- Its own File, Edit and View menus in the window rather than in the system menu bar
- Configurable TITLE and CONTENT guideline margins, stored per document on this device in px or cm
- Image borders and interactive crop handles with a shaded outside area
- Line, arrow and freehand ends chosen per side: none, triangle, open arrow, circle, diamond
- Rotate any object from the grip above its resize handles, in quarter turns with Shift
- Zoom from 50% to 400%, from the toolbar zoom menu or the keyboard
- Slide numbers, toggled from the Slides menu
- Undo and redo, multi-object selection, cut, copy and paste, duplicate
- Align selected objects on their left, center, right, top, middle or bottom, and spread three or more evenly across or down
- Stacking order from the Edit menu or the right-click menu: bring to front, bring forward, send backward, send to back. A new object starts in front
- Copy objects to the system clipboard as PNG, text and editable object data; paste across independent instances or into other apps
- Paste text and images from the system clipboard
- Open and save .pptx, export every slide as a .pdf
- Comments: one note per shape, shown as a badge beside the shape in the editor only and saved as standard presentation comments. Toggle from the toolbar or View → Comments, add from the right-click menu
- Remove Background for raster pictures from the right-click menu: clears the background that touches the picture's border, in one undo step
- Speaker notes for each slide in a box under the canvas, saved as the notes pages PowerPoint and Keynote read
- Animations: an entrance effect per shape (appear, fade, fly in from a side, zoom) with a click number and duration, from the Inspector. Presentation mode plays them click by click, and they are saved as standard pptx animations
- Presentation mode: fullscreen with arrow keys, jump to a slide by number, black or white screen, a laser pointer and an all-slides grid
- CLI and MCP server for agents: summarize a deck, write one from JSON, set animations, render a slide at any click as an image. See [For agents](#for-agents-cli-and-mcp)
- Self update from Settings, Updates
- AI panel backed by a separately installed Codex CLI and its ChatGPT subscription login
- Streaming text, generated images, and non-destructive slide edits from an app-owned conversation
- Slide mode sends the model a measured reading of the slide and a rendered picture of it, so it works from what is there rather than from a guess
- Quick chips above the composer: draw an IT architecture diagram, tidy an existing one, polish or summarise the wording, generate an icon for what the slide says, and four image styles (webtoon, watercolour, flat, 3D)
- Six diagram layouts and ten colour palettes, chosen independently
- Generated images land on the current slide straight away; Cmd+Z takes one back
- Up to three local, read-only conversation archives per document; each archive including images is capped at 128 MiB

## Shortcuts

Cmd on macOS, Ctrl on Windows and Linux.

| Key | What it does |
|---|---|
| Cmd+Z / Shift+Cmd+Z | Undo / redo |
| Cmd+C, Cmd+V | Copy selected objects, or paste the latest system clipboard text or image |
| Cmd+X | Cut the selected objects to the clipboard |
| Cmd+D | Duplicate the selected objects, or the whole slide when nothing is selected |
| Cmd+S | Save |
| Cmd+N, Cmd+O | New deck in a separate process, or open a deck: in this window when it shows no file, otherwise in a separate process |
| Cmd+F | Search text and code across all slides; Enter / Shift+Enter moves between results |
| Cmd+Up / Cmd+Down | Move the current slide one place earlier or later |
| Cmd+B, Cmd+I, Cmd+U | Bold, italic, underline the selected unlocked text box |
| Cmd++ / Cmd+- | Zoom in / out |
| Cmd+0 | Fit the slide to the window |
| Shift while drawing | Square or circle; lines and arrows snap to 45 degrees |
| Shift while resizing | Keep the proportions the object already has; line and arrow stay on their original axis |
| Shift while dragging | Move on one axis only |
| Shift+click | Add an object to the selection, or drop it out. Over empty space it keeps the selection |
| Drag on an empty slide | Select touched outlines or filled regions as you drag; hollow interiors alone do not select the enclosing shape. Locked objects are skipped, and the drag can start outside the slide |
| Alt+drag on an empty slide | Select only objects that lie entirely inside the area |
| Alt+click | Select the next object underneath in a stack |
| Tab / Shift+Tab | Select the next / previous object |
| Cmd+drag | Drag a copy and leave the original in place |
| Cmd+Shift+drag | Same, with the copy kept on one axis |
| V R O B L A P T | Select, rectangle, ellipse, speech bubble, line, arrow, pen, text |
| Arrows | Nudge the selection by 1px, or 10px with Shift |
| Delete, Backspace | Delete the selection when the editor has focus; otherwise delete the current slide. Inside a text box being edited they delete a character instead |
| Shift while rotating | Quarter turns only |
| Double click on a shape | Edit its text |
| Click a comment badge | Open or close that shape's comment; Cmd+Enter saves it, Esc discards it |

While presenting:

| Key | What it does |
|---|---|
| →, ↓, Space, Enter, PageDown, click | Next slide |
| ←, ↑, Backspace, PageUp | Previous slide |
| Home / End | First / last slide |
| Number, then Enter | Go to that slide |
| B / W | Black or white screen; any key brings the slide back |
| L | Laser pointer on or off |
| O | All slides as a grid; arrows and Enter or a click pick one |
| Esc | Leave the presentation, or the grid |
| Typing over a selected shape | Starts writing in it. The tool letters come back once nothing is selected |

## For agents: CLI and MCP

Both work on .pptx files directly; the app does not have to be running. Build the CLI once (Rust toolchain):

```bash
cd product/akbun-makepresentation/workspace && npm run build:cli
```

The CLI prints JSON. Slide and shape numbers are 1-based, as `summary` lists them:

```bash
src-tauri/target/release/makepresentation-cli summary deck.pptx
src-tauri/target/release/makepresentation-cli animate deck.pptx 1 3 fly --from bottom --order 2
```

| Command | Does |
|---|---|
| `summary <pptx>` | Slides, shapes (number, kind, box, text), animations, clicks per slide |
| `read <pptx>` | The whole deck JSON |
| `write <json or -> <pptx>` | Writes a deck JSON as pptx |
| `animate <pptx> <slide> <shape> <effect> [--order N] [--duration MS] [--from SIDE]` | Sets an entrance animation; `none` removes it |

Register the MCP server with Claude Code (absolute path; needs node 22+):

```bash
claude mcp add akbun-makepresentation -- node /path/to/portfolio/product/akbun-makepresentation/workspace/mcp/server.mjs
```

Tools: `deck_summary`, `write_deck`, `set_animation`, `render_slide` (the slide at a click as a PNG on macOS, SVG elsewhere).

## Directory layout

| Directory | Description |
|---|---|
| [workspace/](./workspace/) | Source code: the page in src/, the Tauri shell and the deck model crate in src-tauri/ |
| [design-proposal/](./design-proposal/) | Interactive UI proposal and PNG previews, with English and Korean interface options |
| [wiki/](./wiki/) | What the next agent reads before taking over |
| [human-wiki/](./human-wiki/) | Architecture and decisions the human maintainer must understand |
| [adr/](./adr/) | Decision records |

## Quick start

Run in development (needs Rust and Node):

```bash
cd workspace
npm install
npm start
```

AI features additionally require Codex CLI on `PATH` and a ChatGPT login made with `codex login`. The app does not bundle Codex, copy its credentials, or support API key authentication. Settings, AI only reports whether that existing subscription login is available.

Run the tests, which need no app binary:

```bash
npm test
npm run test:rust
```

Build the installable app:

```bash
npm run dist
```
