# Feature map

What a user can see and act on, by the name this wiki uses for it. Use these names in requests and reviews. Selectors are from `workspace/web/index.html`; cards, the toolbar above a selection and the panel are rendered by `workspace/web/app.js`.

| Name | Selector | What it does |
|---|---|---|
| Board | `#board`, `#world` | The endless canvas. Drag empty space or scroll to pan, pinch, Cmd+wheel, or hold the wheel button and drag up or down to zoom at the pointer, Space to centre the selected cards (the whole board when none is selected), double-click to add a note, Shift+drag to select several. The view is remembered per storyboard |
| Level of detail | `#world[data-lod]` | `near` shows everything, `mid` (below 75%) hides the shot line, `far` (below 40%) leaves pictures, numbers and section names |
| Scene card | `.card` | Picture with number, length and marks, then what we see, what we hear and one line of shot and sound. Click selects, a second click on words edits them |
| Marks | `.marks .mark` | Needs changes, Approved, and the count of open comments. Other statuses show nothing |
| Section name | `.card .section` | Title of a part, above its first scene |
| Play line | `#lines`, `.gap` | Connects scenes in play order. The dot adds a scene there; a card dropped near it moves into that place |
| Note | `.note` | Text or a reference picture (`ideas` rows). The dot at its corner resizes it |
| Selection toolbar | `#tools` | Add or replace picture, Details, Make scene, Delete |
| Storyboard button | `#btn-project` | Title, scene count and length. Opens the menu |
| Storyboard menu | `#menu` | Other storyboards, new, open and save `.zip`, About this video, exports, import, Connect AI, Storage, delete |
| Comments button | `#btn-comments` | Open comment count; opens the comments panel |
| Play | `#btn-play`, `#player` | Plays from the selected scene in the frame set in About this video (16:9 or 9:16): picture, keyframe framing, captions, narration as subtitles, one track segment per scene |
| Page bar | `#pages` | Along the bottom edge. Switches between Storyboard and Sheets; the page is remembered |
| Sheets page | `#sheets` | Covers the board. The list of sheets on the left, the open sheet on the right |
| Sheet list | `#sheet-list` | Characters, Props, Places, Effects, each with a button to add one. Shows the first picture, status, and pictures drawn out of all |
| Sheet | `#sheet` | Name, missing count, status, fixed look, never, note, the scenes it is in, then its boxes by section |
| Box | `.cell`, `.cell.missing` | One picture of a sheet. Dashed with "Not drawn yet" while empty. Click, drop or paste to fill, click a picture to look closer (`#zoomed`) |
| Add bar | `#dock` | Add scene, Note, Image |
| View bar | `#zoom` | Tidy up, zoom, 100%, Fit |
| Panel | `#panel` | Closed until asked for. One of scene details, comments, About this video, Connect AI or Storage |
| Scene details | `#panel[data-view="scene"]` | Picture with comment pins, comments, the sheets in this scene, shot, move, text on screen, sound effects, section, status, and collapsed Music, Keyframes and Production notes |
| Comment pins | `#panel .pinbox`, `.pin` | Click the picture to place a pin, then comment. Numbers match the comments |
| Keyframe editor | `#panel .keyframe` | Time, easing, zoom, focus, action, caption, sound, prompt and picture of one keyframe |
| Production notes | `details` titled Production notes | Fields agents and imports fill. Shown only when something is in them |
| Connect AI | `#panel[data-view="agent"]` | State of the command and the skill, Install skill, a request to copy, MCP settings |
| Storage | `#panel[data-view="storage"]` | Sizes, unused pictures, picture folder, data folder |
| Questions and notices | `#dialog`, `#toast` | Confirmation or text input; short results and errors |
| App menu | native menu | Standard macOS menu plus Check for Updates… |

## Checking the page

The page needs the API, so run `serve` (see development.md) rather than a static server, then open `http://127.0.0.1:4780/`.
