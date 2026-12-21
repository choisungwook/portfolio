---
type: Decision
title: The desktop app binary is the CLI, and the page stays a web page
description: One install gives a window and the agent command; the window shows the same local server a browser can open.
tags: [architecture, tauri, cli, mcp]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-21T14:20:00Z }
---

## 결정

The product is a Tauri app. Its binary runs every CLI and MCP command when it gets arguments and opens a window when it gets none. On launch from an Applications folder it links `~/.local/bin/akbun-storyboard` to itself. The window starts the `serve` HTTP server in its own process and loads that page, with no Tauri commands exposed to it. Standalone archives remain for Linux, Windows and Intel Macs.

## 이유

- Starting a server from a terminal was the first obstacle for the person, and the command had to be installed separately. With one binary the app and the command cannot differ in version, and an update replaces both.
- A link needs no administrator password, unlike `/usr/local/bin`. It is made only from an Applications folder because an app opened from the dmg disappears and would leave a dead link.
- An older akbun-storyboard at that path is replaced, since agents would otherwise keep calling old operations. Any other program there is left alone. The skill is installed only on request, because it changes how the person's agents behave.
- Rewriting the page on Tauri commands would have made a second backend and cut off the iPad, which opens the same page over the LAN. It also keeps native powers away from a page that shows content from agents and imported files.
- Agents write to SQLite directly, so the app does not need to be running for them to work.
