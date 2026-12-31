# akbun-storyboard

A desktop storyboard for videos that a person and AI agents edit together. Scenes sit on an endless board: a picture, what we see, what we hear. Move them anywhere with the mouse. Installing the app also installs the `akbun-storyboard` command, so an agent can edit the board you are looking at, and its changes appear within two seconds.

## What it does

- An endless board that pans and zooms. Scenes, notes and reference pictures go wherever you put them. One line shows the play order, which does not change when a card moves
- Little to read at a time. From far away only pictures, numbers and section names remain; everything beyond the picture and two lines of text stays in a panel until you ask for it
- Edit words where they are, drop or paste pictures onto a scene, drop a scene on the line between two others to reorder, undo with Cmd+Z
- Play the board as a rough cut, wide or vertical: each scene for its length, with narration as subtitles and keyframe zooms
- Comments on a scene, a spot in its picture, or the whole board. Agents treat open comments as requests, resolve them and reply. Approved scenes are left alone
- Sheets for characters, props, places and effects: fixed words and reference pictures that keep every scene looking the same, with the pictures still missing in plain sight
- Timed keyframes inside a scene (image, framing, caption, sound cue), music over a range of scenes, and sound effects
- Save a board as one `.zip` with every picture, export Markdown for AI, a narration script, a shot list CSV, a per-scene list for a video generation model or the title and description for a YouTube upload, and round-trip the `storyboard.json` of the akbun-youtube-storyboard skills
- Disk use is visible, and replacing or deleting a picture removes its file

## Directory

| Path | Contents |
|---|---|
| `workspace/` | Rust core (`src/`), the board page (`web/`, compiled in), agent skill (`skill/`), desktop app (`desktop/`) |
| `wiki/` | Architecture, development and feature map for whoever takes over |
| `knowledge/` | Decision records |
| `changelog/` | Release notes and a code walkthrough per version |

## Quick start

On an Apple Silicon Mac, download the dmg from the [releases](https://github.com/choisungwook/portfolio/releases?q=akbun-storyboard) and drag the app to Applications. The build is unsigned, so clear the quarantine flag once before opening it:

```bash
xattr -cr /Applications/akbun-storyboard.app
```

Open the app. It sets up `~/.local/bin/akbun-storyboard`, and Connect AI in the storyboard menu installs the agent skill for Claude Code and Codex.

On Windows, Linux and Intel Macs, download the archive for the platform and use the same board in a browser:

```bash
akbun-storyboard serve --open
```

[manual.md](manual.md) is the user manual. To build from source, see [wiki/development.md](wiki/development.md).

## For AI agents

Every operation is available as a CLI command, an MCP tool (`akbun-storyboard mcp`) and `POST /api/op/<name>`, with the same names and arguments. `akbun-storyboard ops` lists them with JSON schemas. The agent playbook ([SKILL.md](workspace/skill/akbun-storyboard/SKILL.md)) is compiled into the binary: `akbun-storyboard skill install` puts it in `~/.claude/skills/` and `~/.codex/skills/`, and MCP clients without skills read the same text from the `agent_guide` tool. `project_render` returns the whole board as Markdown, the quickest way to read it before editing, `board_get` and `board_arrange` read and change where the cards sit, and `board_show` brings a scene, note or sheet into view in the open app. `scene_brief` gives everything needed to draw one scene, including the reference pictures of its sheets.
