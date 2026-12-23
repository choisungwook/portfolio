---
type: Decision
title: Skip hidden buildings by asking the graphics card
description: Occlusion queries pay for the cars, people and street furniture.
tags: [webgl, performance]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T12:00:00Z }
---

# Skip hidden buildings by asking the graphics card

## 결정

Each chunk of the city is drawn only if its box was visible in an earlier frame. The time this frees goes into detail near the street. The triangle limit in the budget test stays where it was, and counts the city without skipping.

## 이유

Frame time hardly grew with the resolution, so the cost was in triangles, and in a street most of them stand behind the first row of buildings. A list of visible blocks made ahead of time would need no queries, but it lengthens loading and fails for the camera behind the rider and for the map. The queries answer a frame or two late, which is why new and near chunks always count as seen.
