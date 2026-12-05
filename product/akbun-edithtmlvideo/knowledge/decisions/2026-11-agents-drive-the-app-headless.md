---
type: Decision
title: CLI and MCP render by running the app headless
description: Comment tools edit comments.json; frame and export run the installed app with --frame or --export.
tags: [mcp, cli, agent]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T10:00:00Z }
---

## 결정

The CLI and the MCP server share `cli/ops.mjs`. Comment tools edit `comments.json` directly; frame and export run the installed app with `--shot <file> --frame <t> --out` or `--export` and read the path it prints. The MCP server is dependency-free stdio JSON-RPC, and `render_frame` returns the PNG as an image.

## 이유

- akbun-makevideo's MCP attaches to the running app over a socket because its state (timeline, undo) lives in the app. Here the state is the files in the shot folder, so editing them directly is simpler and works with the app closed.
- Rendering does need a browser engine. Running the app once headless draws with the same engine the user sees.
- An agent can read the comments, change the shot HTML, look at the frame at each comment's shot and time, delete what it addressed, and export. Timing and text need no tool: the agent edits the same `CUE`, `LEN`, `SAY` and string literals the app rewrites.
