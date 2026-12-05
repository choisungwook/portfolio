---
type: Decision
title: HTML shots get their own app, not a place in akbun-makevideo
description: Playing and editing HTML shots is a separate product; akbun-makevideo stays a timeline editor over media files.
tags: [architecture, ffmpeg]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T10:00:00Z }
---

## 결정

Playing, editing and exporting akbun-explainer-figure shots is its own product, akbun-edithtmlvideo, not a feature of akbun-makevideo. The editing feel is borrowed from akbun-makevideo (a timeline of clips, a preview, drag to move and trim), but what is edited is the shot HTML, not a project model.

## 이유

- akbun-makevideo is a timeline editor over media files whose picture goes through its own compositor and whose state lives in a Rust model. A shot needs a browser engine to draw, and its truth is a text file an agent also edits; putting both into one pipeline mixes two models.
- The stack and patterns were reused instead: Tauri with a plain page, ffmpeg as a CLI child process, looking in the Homebrew folders because an app started from Finder has no login PATH.
- The hand edit (noise removal, voice-over, sound) happens in DaVinci Resolve, so this app stops at what Resolve imports: MP4, SRT and FCPXML.
