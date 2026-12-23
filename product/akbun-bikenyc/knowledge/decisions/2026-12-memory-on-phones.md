---
type: Decision
title: Keep Safari from copying the city's index buffers
description: Flat values come from the first corner of a triangle, and the walls are uploaded in parts, so that a phone can hold the page.
tags: [webgl, memory, safari, mobile]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T10:25:00Z }
---

## 결정

`createGL` switches on `WEBGL_provoking_vertex` with the first corner. The corners of a triangle must therefore agree on every flat value; `sculpt` is the one exception and puts the corner that counts first. `buildWalls` hands the city over in parts that reuse one piece of memory. Tests in `budget.test.mjs` hold the extension, the size of the parts, and the corners of the city and street meshes. The order of corners in `sculpt` has no test.

## 이유

iPhone Safari closed the page with "A problem repeatedly occurred". WebGL takes flat values from the last corner and Metal from the first. To hide the difference, Safari copied the index buffer from the first index drawn to its end, once for every place a draw started at. With all walls in one buffer that came to 12.6 GB in the page's process, measured in WebKit on a Mac at phone size. It is now 0.7 GB while riding and about 1.2 GB for a moment while loading, and the picture is the same.

Pausing between loading steps and waiting for the card after each part did not lower the peak. If phones with little memory still close the page, the next step is to draw each wall as one instance instead of four corners, which would save about 100 MB.
