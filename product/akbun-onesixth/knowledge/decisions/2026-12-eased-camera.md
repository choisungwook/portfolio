---
type: Decision
title: Every camera wish is eased more than once
description: States only say what they want; the camera is never set.
tags: [camera, motion]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T18:14:34Z }
---

## 결정

`Camera.update()` works out a wish for each state and passes it through easings in a row: three for the turn, two for distance, height and angle. Only a restart cuts, behind a dark screen.

## 이유

One easing hides a jump but leaves a corner: the speed changes at once, and that reads as a jerk when nothing else moves. With two, turning still changed by 0.2 degrees between two frames when the fall begins. `camera.test.js` plays the whole loop and holds both the step and the change of the step.
