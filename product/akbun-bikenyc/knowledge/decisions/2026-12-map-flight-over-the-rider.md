---
type: Decision
title: Fly to the map straight over the rider
description: The flight between street and map keeps the rider in the middle and grows the distance by a steady factor.
tags: [camera, ui]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T06:29:49Z }
---

# Fly to the map straight over the rider

## 결정

One number, `S.up`, says how far the camera is between the street and the map. The map opens with the rider in the middle. The camera looks almost straight down while it is between the buildings.

## 이유

- Blending the two camera positions moved the eye sideways at a steady speed while it was still low. It went backwards through about twenty frames of buildings and was 800 metres away before it reached 180 metres up.
- Heights from 2 to 2,300 metres need a steady factor, not steady metres. Otherwise the start is a jerk and the end crawls.
- With one number the flight can turn round halfway. A blend from a stored camera had to start again.
