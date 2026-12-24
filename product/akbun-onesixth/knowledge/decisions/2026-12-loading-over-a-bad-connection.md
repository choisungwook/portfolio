---
type: Decision
title: Loading must survive a bad connection
description: The page asks for every module at once and explains the wait without needing any other file.
tags: [loading, network, http3]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T06:02:26Z }
---

## 결정

`index.html` lists every module as `modulepreload` and carries the waiting screen by itself: words in both languages, and a notice after 8 seconds or when a module is missing. All of the style is in the page too, not in a file of its own. There is still no build and no bundle.

## 이유

- In one Chrome, the HTTP/3 connection to the site had gone bad: answers came 5 to 20 seconds apart, while a fresh connection from the same tab took 0.1 seconds. Reloading used the same bad connection again. All 71 KB arrived after 236 seconds.
- A page cannot repair the connection, but it can wait for it once instead of once per level of imports. With every script and style held back 9.5 seconds over HTTP/2, the start came after 11 seconds instead of 30. With 0.7 seconds, all files were there after 0.8 seconds instead of 2.2.
- The words of the waiting screen used to come from a module, so a stalled load was a black page that looked broken.
- Safari runs the modules without waiting for a style sheet linked in the body, so a late one showed the game in pieces, and a lost one left it so. Style inside the page cannot come late.
- One bundled file would load as fast, but needs a build step, or a copy of the code that can fall behind. A test compares the list with the folder instead.
