---
type: Decision
title: Limit channels by country, not views by comment language
description: Only channels from South Korea, the United States, Japan and Europe are listed, and comments are no longer read.
tags: [youtube, metric, workers]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-25T01:30:00Z }
---

## Decision

A channel is dropped when its profile names a country other than South Korea, the United States, Japan or a European one (EU, EFTA, United Kingdom). A channel that names no country stays, because the field is optional. Reading comments to estimate the views from Korea is removed.

## Reason

- The estimate cost up to 18 more requests a run. The mean CPU time was 17 ms over the 14 runs before it and 28 ms over the 23 runs after it, against a limit of 10 ms on Workers Free. Other settings changed at the same time, so not all of the rise is due to comments.
- The country comes with the channel request that a run makes anyway, so it costs no extra request.
- A run reads 20 channels, not the 30 it read before the estimate, to keep the CPU time down.
- The cost is known: of 7 videos with fewer than half Korean comments, 5 were from channels in South Korea and 2 from a channel without a country. This rule keeps all of them. A Korean channel's video that spread abroad can therefore be listed.
- YouTube shows views by country only to the owner, so the viewers' country cannot be used.
