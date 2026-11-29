---
type: Decision
title: Export lives in its own app, not in akbun-makevideo
description: HTML scene to video is a separate product; akbun-makevideo stays a timeline editor.
tags: [architecture, ffmpeg]
generated: { by: claude-code/claude-opus-5-5, at: 2026-11-29T07:00:00Z }
---

## 결정

Exporting an HTML scene to video is its own product, akbun-edithtmlvideo, not a feature of akbun-makevideo. Editing (the interpolation spec between steps, caption timing) belongs to whatever writes the scene folder; this app plays it, collects area comments and exports.

## 이유

- akbun-makevideo is a timeline editor over media files. It already drives ffmpeg as its render engine, so it is ffmpeg friendly, but its input is video and audio files and its picture goes through its own compositor. An HTML scene needs a browser engine to draw it; putting that into the same pipeline mixes two models.
- The stack and patterns were reused instead: Tauri with a plain page, ffmpeg as a CLI child process, looking in the Homebrew folders because an app started from Finder has no login PATH.
- The hand edit (noise removal, voice-over, sound) happens in DaVinci Resolve, so this app stops at what Resolve imports: MP4, SRT and FCPXML.
