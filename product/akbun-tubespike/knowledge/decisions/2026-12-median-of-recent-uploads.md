---
type: Decision
title: Compare with the median of recent uploads
description: The usual is a median over the same format, so no view history has to be stored.
tags: [metric]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T03:15:44Z }
---

## Decision

The usual is the median views of the channel's other recent uploads in the same format, leaving out uploads younger than 3 days. The period filter means upload time.

## Reason

- One old hit pulls an average up and hides new spikes. A median ignores it.
- Shorts and regular videos have different view levels, so mixing them makes one look like a spike.
- Measuring views gained per day would need snapshots of every video over time. Comparing uploads works from the first run and stays far from the 30 day storage limit.
- The cost is that an old video that takes off again is not found, and a very new video is judged low.
