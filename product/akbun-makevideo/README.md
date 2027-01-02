# akbun-makevideo

Desktop video editor: a multi track timeline, a live preview, and a render to HD, FHD or 4K. Built on Tauri with a plain HTML/JS page, so there is no build step. The editing model lives in Rust and every edit is an undoable command; ffmpeg does the render.

## What it does

- Menu bar: new, open, save, save as, close, import media, render, settings
- Projects are folders under a workspace directory (`~/Documents/akbun-makevideo` by default, settable), with an Open list instead of a file dialog
- Media Pool: bins and timelines on the left, the files of the open bin on the right. Drag a file onto a bin to move it, click a timeline to open it; each timeline has its own frame size. Drop files from Finder or import them, with kind, length and size read by ffprobe. **Importing references the file where it is — media is never copied into the project**
- Program monitor: the render's own compositor draws straight onto a surface in the window, and the audio clock decides when each frame is shown. Playing and stopped are the same picture, so what is on screen is what will be in the file
- Source monitor: preview an asset independently, mark frame-aligned in and out points, then insert, overwrite or append video, audio or both
- Global Action Bar: toggle Inspector, Shape, Marker and AI in the shared right panel, and hide the Media Pool or the Source Monitor to give the Program Monitor the room. Debug is in the View menu
- AI panel: stream text or generated images through a separately installed Codex CLI using its ChatGPT subscription login; choose an available subscription model and reasoning effort; conversations stay in app-owned bounded storage
- [Astra edit studio](./wiki/architecture/astra-editing.md): 단계별 컷·B-roll·모션 그래픽·음악·자막 편집 제안과 검토 후 일괄 적용
- B-roll 구간의 시각 표본 분석과 검색, text/shape 애니메이션·자막 스타일 재사용 라이브러리
- AI captions: extract timeline audio as mono 16 kHz 48 kbps MP3, transcribe it through OpenAI, LiteLLM, Google Cloud Speech-to-Text, Azure Speech or a compatible endpoint, then edit timestamped subtitles in the right panel
- Silence removal: detect configurable quiet ranges with ffmpeg and ripple-delete them across every track as one undoable edit
- Loudness levelling: one checkbox per clip measures its sound and holds a single gain that puts it at -16 LUFS without letting the peak past -1 dBTP. A fixed gain rather than a riding filter, so the clip sounds the same wherever playback starts and in the render
- Mirror a clip left to right or top to bottom, and correct its brightness, contrast and saturation, from the Inspector. The correction sits on top of the clip's LUT and is drawn by the same compositor in preview and render
- Noise reduction: a per-clip toggle and strength in the Inspector, applied as the same ffmpeg `afftdn` filter in preview and render; no model download
- Filler removal: word timestamps from the speech endpoint (a local whisper server keeps it offline) and a local chat model through an OpenAI-compatible endpoint such as Ollama or LM Studio pick filler words and false starts; the cuts are reviewed in a checklist, then ripple-deleted as one undoable edit
- Inspector: edit a selected layer's position, size, rotation and opacity, plus text, shape, subtitle or clip-specific properties
- The older preview — stacked media elements, with the composited frame swapped in when the playhead stops — is still there as a setting and as the automatic fallback when the monitor cannot start
- Timeline: up to eight video and eight audio tracks, linked picture and sound from video assets, drag to move, drag an edge to trim
- Frame rates including the broadcast ones — 23.976, 29.97 and 59.94 are held as the exact ratios they are, so a camera file stays in step with itself. The clock reads in timecode and the arrow keys step a frame at a time
- Split at the playhead, from the toolbar button or Cmd+B
- Undo and redo across everything: moves, trims, splits, imports, track changes and the timebase. A drop that imports three files and lays down three clips comes back on one press
- Ripple delete: take a clip out and close the gap behind it
- Magnet: snap clips and the playhead to nearby edges, toggled from the toolbar
- Hide, mute and lock per track. A locked track still plays and renders, and refuses every edit until it is unlocked — including a ripple or a linked move that starts on another track
- Edit and Deliver pages, switched at the bottom of the window. Deliver (Cmd+E) has the render settings on the left and a render queue on the right: mp4 at 480p, HD, FHD or 4K long edge, the whole timeline, a section between markers or an in and out point. A queued job keeps the edit as it was when it was added, and a taken file name is numbered instead of overwritten
- Renders composite on the GPU by default so the preview frame and the file agree, with a software compositor when there is no GPU and the ffmpeg filter graph as a faster route
- GPU rendering when the machine has it: the encode moves to Apple VideoToolbox (or NVENC), detected by actually trying it, with an automatic fall back to the CPU if it fails
- Preview quality, defaulted to Half so a few tracks at once still play
- Upload to YouTube: sign in through the browser (OAuth, no password in the app), connect several channels or brand accounts, pick one per upload with a default preselected, and send the render with a title, description, chapters from markers, visibility and progress. [Setup](./docs/04-youtube-upload.md)
- Dark by default. The sun or moon at the bottom right switches to light and back, and Settings can follow the system instead
- Self update from Settings → Check for Updates
- Local MCP server for AI clients, installable as a one-file .mcpb bundle, and a terminal CLI over the same socket: [MCP setup](./docs/01-mcp-setup.md), [CLI](./docs/03-cli.md)

## Requirements

Rendering and media probing need **ffmpeg** on the machine:

```bash
brew install ffmpeg
```

Everything else works without it. An app launched from Finder does not inherit a login shell, so `/opt/homebrew/bin` is not on its PATH; the app looks there directly, and Settings → Preview & Tools takes a folder if ffmpeg lives somewhere else.

Homebrew's ffmpeg is built with VideoToolbox, so GPU encoding works out of the box on a Mac. Settings → Preview & Tools says which encoder was found, or why none was.

AI conversations additionally need Codex CLI on `PATH` and a ChatGPT login made with `codex login`. Speech recognition is billed separately by its provider; its credential is kept only in memory for the app session and is never stored in settings.

Filler removal can run fully offline: point Speech recognition at a local OpenAI-compatible whisper server (Custom provider) and Settings → Filler removal at a local chat model. With Ollama that is:

```bash
ollama pull gemma3:4b
```

## Shortcuts

Cmd on macOS, Ctrl elsewhere.

| Key | What it does |
|---|---|
| Space | Play or pause the preview |
| L / K | Play / pause |
| I / O | Mark the source in / out point |
| M | Add a marker at the playhead |
| = / - | Zoom the timeline in / out (Cmd or pinch with the wheel does the same) |
| Shift+Z | Zoom the timeline to fit the edit |
| Cmd+1 / Cmd+2 | Show or hide the Media Pool / the Source Monitor |
| Cmd+B | Split at the playhead |
| Cmd+N / Cmd+O / Cmd+S / Shift+Cmd+S | New, open, save, save as |
| Cmd+I | Import media |
| Cmd+E | Open the Deliver page |
| Cmd+Z / Shift+Cmd+Z | Undo, redo |
| Delete | Delete the selected clip |
| Shift+Delete | Delete it and close the gap behind it |
| ← → | Step one frame, or one second with Shift |
| Home | Back to the start |
| Escape | Close a menu or a sheet |

## Directory layout

| Directory | Description |
|---|---|
| [workspace/](./workspace/) | Source code: the page in src/, the Tauri shell and the model, render and compositor crates in src-tauri/ |
| [designs/](./designs/) | Figma-importable SVG layout, design tokens and UI interaction rules |
| [wiki/](./wiki/) | What the next agent reads before taking over, one page per part under [wiki/architecture/](./wiki/architecture/) |
| [adr/](./adr/) | Decision records |
| [quality/](./quality/) | Playback quality harnesses, thresholds and baseline |

## Where things go

```text
~/Documents/akbun-makevideo/     the workspace, set in Settings
  summer trip/                   one folder per project
    project.akbunvideo           the edit: settings, media paths, tracks, clips
    summer-trip-fhd.mp4          renders default here
```

The project file stores **paths** to media, not media. Moving or deleting an imported file breaks its clips, which show hatched red in the timeline and are skipped by the render. See [wiki/architecture/workspace-and-files.md](./wiki/architecture/workspace-and-files.md).

## Quick start

Run in development (needs Rust and Node):

```bash
cd workspace
npm install
npm start
```

Run the tests, which need neither an app binary nor ffmpeg:

```bash
npm test
npm run test:ai
npm run test:edit
npm run test:rust
npm run test:present
```

Build the installable app:

```bash
npm run dist
```

## 사용 매뉴얼과 AI 제어

- [사용자 매뉴얼과 현재 기능](./user-manal.md)

- [Codex·Claude 로컬 MCP 연결](./docs/01-mcp-setup.md)
- [MCP 편집과 롤백](./docs/02-mcp-editing.md)
- [MCP·Computer Use용 AI 매뉴얼](./ai-manual.md)
