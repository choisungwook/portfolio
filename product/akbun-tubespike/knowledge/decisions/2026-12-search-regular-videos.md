---
type: Decision
title: Search only for regular videos
description: A search without a length finds mostly channels that live on Shorts, so regular videos were rare.
tags: [youtube, fields]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T07:09:12Z }
---

## Decision

The search asks for videos of 4 to 20 minutes (`videoDuration: medium`). Shorts still appear, from the uploads of the channels found this way.

## Reason

- The first two fields collected without a length had 11 regular videos and 56 Shorts. Results are ordered by views, where Shorts are ahead, and a channel with few regular uploads has no usual to compare with.
- Searching once per length would double the searches to 96 a day, close to the limit of 100.
- The cost is that channels that only post Shorts, or only videos over 20 minutes, are hardly found.
