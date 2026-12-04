---
type: Decision
title: One plain page, served by Tauri and by a node server
description: Desktop app and local web app share src/; no framework, no build step, no Astro.
tags: [architecture, tauri]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T07:00:00Z }
---

## 결정

The console is one plain HTML, CSS and JavaScript page in `workspace/src/`. The desktop app is Tauri; the web app is `server.mjs` on node with no dependencies. Both load the same page and differ only in `backend.js`.

## 이유

- Both were asked for, and a shared page means a fix lands in both at once. akbun-edithtmlvideo already ships this split, so the patterns were reused.
- Astro and the Cloudscape React components were considered. Both need a build step, which the repository rules avoid for product pages: the source that runs is then the source in the repository, and CI tests run on plain node.
- Tauri over Electron: no tray, no node-only library, and only macOS and Windows builds, so none of the reasons for Electron apply. The installer stays under 10 MB.
- The web app binds to 127.0.0.1 only and checks the Host header, because it hands the emulator's keys to the page.
