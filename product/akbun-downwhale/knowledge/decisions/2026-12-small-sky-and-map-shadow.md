---
type: Decision
title: The sky is drawn at half size and mountain shadows are kept in a map
description: Two costs that every pixel paid were moved out of the main pass.
tags: [rendering, performance]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T03:30:21Z }
---

## 결정

The volumetric cloud is marched at half resolution and stretched, with the sun and the stars added at full size. Whether the mountain hides the sun is worked out once for the whole map and only again when the sun has moved.

## 이유

At first both were computed for every pixel of every frame, which gave 17 frames a second at 2048 by 1536 on an Apple M4. Clouds are soft enough that half size does not show, and the shadow of a mountain hardly changes between frames. The same machine now holds 60 frames a second; one frame costs 10 to 14 ms at 1792 by 1344.
