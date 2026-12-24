---
type: Decision
title: Draw straight to the screen
description: No extra render targets, so a phone keeps the page open.
tags: [webgl, memory, safari, mobile]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T18:14:34Z }
---

## 결정

There is no HDR target, bloom, or depth copy. Glare, lamps and lines are additive shapes drawn last. The picture has at most 1.5 million dots on a phone, textures take under 26 MB and buffers under 5 MB. `budget.test.js` holds these limits, and also that no frame creates a buffer or a texture.

## 이유

iPhone Safari closes a page that takes too much memory, without an error. Space is black, so the few bright things can be drawn as shapes, and a multisampled float target, the largest single cost of such a page, is not needed. One round of the loop in WebKit at phone size stayed under 140 MB, where [akbun-bikenyc](../../../akbun-bikenyc/knowledge/decisions/2026-12-memory-on-phones.md) uses 0.7 GB.

Safari can also take the graphics card away. Everything on the card is made by `Renderer.make()` from the ground kept in memory, so it is simply run again. What the walk leaves behind, footprints and the planted flag, is sent again with the next frame, because a new renderer has not drawn any version of it.
