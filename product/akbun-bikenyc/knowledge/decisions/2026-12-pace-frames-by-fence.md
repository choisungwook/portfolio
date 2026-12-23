---
type: Decision
title: Pace frames by a fence and stop when too slow
description: The page never has more than one frame waiting on the graphics card.
tags: [webgl, safety]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T06:45:41Z }
---

# Pace frames by a fence and stop when too slow

## 결정

A new frame starts only after the fence of the last one has passed, and every frame stays on screen for the same number of refreshes, about 60 a second even on a 120 Hz display. Slow frames lower the resolution, then the quality, and a card that is too slow at Low ends the ride. A test runs the renderer on a stub context and caps the triangles per view.

## 이유

The development machine froze and restarted while an early version was drawing ten million vertices in a plain animation loop. The cause was not proven, but the time matched. A loop that only follows the display rate keeps queueing work that the card cannot finish, and the whole desktop shares that card.

Letting a second frame wait behind the first was tried to hide small hitches. In two runs the ride fell from 60 to about 4 frames a second after some ten seconds, and the machine had started to swap by the second. With one frame it held 60 in the same places. Why was not found out.

Frames that are fast on average can still look broken. At 120 Hz a card that needs 8 to 16 ms can change between one, two and three refreshes per frame, and moving things then jump. An even 60 looks calmer than an uneven 80. Tests at 60 Hz and full HD did not show it.

Browsers slow down a page that is covered or not in use. The page once took that for a weak card, switched to Low and saved it. Only a page with focus is judged now, and the drop is not saved.
