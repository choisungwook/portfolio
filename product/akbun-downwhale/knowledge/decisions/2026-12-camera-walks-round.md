---
type: Decision
title: The camera moves in angles about the rider, and only a closed curtain may cut
description: Views blend by letting their difference die away, so that no transition is written by hand.
tags: [camera, animation]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T18:30:00Z }
---

## 결정

A view is an angle, a distance and a height about the rider, not a point in the world. When the view changes, the old difference and its speed fade on a critically damped spring. A change of place happens behind `Curtain`.

## 이유

- The title looks the rider in the face and the ride looks from behind. A straight line between the two points goes through the rider's head. An angle goes round.
- A blend by time starts from rest, so a view that changes during another change jerks. Carrying the speed over makes any change at any moment smooth.
- While it walks round, the camera keeps looking at the rider. Looking ahead at once turned the picture away at 4.4 radians a second and brought it back.
- On a phone held upright the lens shows only about 17 degrees to each side, so a grab moves the camera round less there.
