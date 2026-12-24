---
type: Decision
title: figure.js shots replace the canvas scene contract
description: The app plays FIG.shot(LEN, t => ...) shots that redraw every frame themselves; window.akbunScene and canvas capture are gone.
tags: [figure, realtime, architecture]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T00:00:00Z }
---

## 결정

The app opens a folder of akbun-explainer-figure shots instead of one canvas scene. figure.js gained a real-time mode: a shot registers `FIG.shot(LEN, t => { ... })`; with `?f=N` it draws once (render.sh and check.sh unchanged), without it it redraws on every requestAnimationFrame and holds the last frame at `LEN`, and with `?paused` it waits for `FIG.play / pause / seek`. The shot runs its own clock; the app sends `play` once and keeps a clock only for the playhead. Two iframes alternate so the next shot is loaded and drawn before → is pressed. `window.akbunScene`, the capture of a scene's own canvas and the `video.html` / `render.html` / `index.html` entry lookup were removed.

## 이유

- akbun keeps HTML → mp4 for the figures and wanted to record the voice-over over the figures playing live, like slides. Baking first costs about 10 s per second of video.
- Redrawing the whole SVG from `t` costs about 0.2 ms per frame, so the shot can own its clock. Driving it with a `seek` message per frame, as the canvas bridge did, drops frames whenever a message is late.
- One draw function for both modes is what makes the live picture and the render.sh frame the same: the SVG markup after `FIG.seek(N/30)` was byte-identical to `--dump-dom` of `?f=N` for s03, s05 and s08 of the 2026-12-05 episode.
- The canvas contract had one user, the deck-motion edit folder, and akbun chose the figure shots over it.
