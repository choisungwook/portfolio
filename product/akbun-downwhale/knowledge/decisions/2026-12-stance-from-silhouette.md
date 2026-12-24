---
type: Decision
title: The body is read from a silhouette, not from a pose model
description: The empty room is remembered and the outline that differs from it gives lean, crouch and raised arms.
tags: [camera, input, privacy]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T03:30:21Z }
---

## 결정

`Stance` learns the empty room first, then takes the largest region that differs from it. Lean is the angle between the upper and the lower third, crouch and raised arms come from how the top of the outline moves.

## 이유

A pose model would be a download of several megabytes and an outside dependency. The game needs only three signals, and an outline carries all three.

- The price is one extra step for the player: nobody may be in the picture for about two seconds at the start.
- Somebody else walking through the picture, or a camera that is moved, breaks the reading. The keys work at the same time for that case.
- It has been tested with synthetic pictures only, in the tests and as a made-up camera stream in the browser. Thresholds may need tuning with real rooms.
