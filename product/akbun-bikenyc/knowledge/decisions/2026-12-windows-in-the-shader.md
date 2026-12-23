---
type: Decision
title: Draw windows in the wall shader
description: Walls are flat quads; windows, brick and shop interiors are computed per pixel.
tags: [webgl, performance]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T03:30:00Z }
---

# Draw windows in the wall shader

## 결정

Every wall is four vertices. The fragment shader works out floors, windows, sills and rooms from the position on the wall. Real sills, stoops and fire escapes are added only for blocks near the eye, using the same layout function.

## 이유

94,000 buildings with modelled windows would be hundreds of millions of triangles. Per-pixel windows cost the same at any distance, and the geometry close by gives the outline that a flat wall lacks.
