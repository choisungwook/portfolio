---
type: Decision
title: Everything is computed in the page, with no library or asset
description: WebGL2 and Web Audio are used directly, and shapes, textures and music are generated.
tags: [webgl2, web-audio, dependencies]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T07:30:00Z }
---

## 결정

No npm package, image, font or model is added, and no sound file but the [recorded voice](2026-12-a-storyteller.md), which a page cannot compute. The page is static files without a build step.

## 이유

The whole game stays readable as source and small enough to load on a phone connection, and nothing in it can go out of date or bring a licence with it.

- The rider, the penguin and the gull are distance fields turned into a skinned mesh at load. This costs under a second and saves an asset pipeline.
- System fonts stand in for a web font, so the lettering differs a little per platform. The name on the title is drawn as paths for that reason.
- Adding a dependency later is possible, but it brings a lockfile, an install step in CI and a build with it. Weigh that against what it replaces.
