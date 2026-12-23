---
type: Decision
title: The time of day depends on the place, not on the clock
description: Sun, sky, haze and exposure are interpolated along the way down.
tags: [rendering, design]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T18:30:00Z }
---

## 결정

`lightAt(s, eyeHeight)` is the only source of light settings. It goes from afternoon at the peak to dusk at the harbour.

## 이유

A slow rider and a fast one both have to arrive at dusk, with the windows lit. A clock would tie the picture to the length of the ride, and stopping on the slope would bring the night.

It also makes every place reproducible: jumping to 2700 m always gives the same picture, which is how the look is checked. The lift can run through the day backwards for free.
