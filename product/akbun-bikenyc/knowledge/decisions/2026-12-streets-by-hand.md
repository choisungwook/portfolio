---
type: Decision
title: Write the street network by hand
description: Avenues, streets and the shoreline are a hand-written list, not map data.
tags: [data]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T03:30:00Z }
---

# Write the street network by hand

## 결정

`city.js` lists the roads, shoreline, parks and landmarks. Blocks and buildings are derived from it with a fixed seed.

## 이유

Map data would bring a licence, a large download and a conversion step. Most of the island is a regular grid that a short list describes well. The cost is that streets below Houston are simplified and ordinary buildings are invented.
