---
type: Decision
title: Keep the whole island
description: A smaller map would load only a little faster.
tags: [performance, data]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T03:40:00Z }
---

# Keep the whole island

## 결정

The map covers all of Manhattan. Loading was shortened elsewhere: a shorter opening flight, shaders compiled while the city is built, and a faster model builder.

## 이유

Measured on an M3 Pro, cutting the map at 125th Street saved about 0.1 s and cutting it at 59th Street about 0.4 s, at the cost of Central Park and everything above it. The opening flight alone took 6.3 s of the 8.9 s before the first ride.
