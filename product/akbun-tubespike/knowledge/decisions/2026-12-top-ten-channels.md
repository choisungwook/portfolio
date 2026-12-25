---
type: Decision
title: Look at the first ten channels of each search
description: A run compares only the channels behind the most viewed search results, and no longer returns to channels that spiked before.
tags: [youtube, workers]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-25T03:20:00Z }
---

## Decision

A run takes the first 10 channels of the search, in order of views, after dropping those from [other countries](2026-12-channel-country.md). Channels that spiked in the last run get no reserved place.

## Reason

- CPU time grows with the number of channels, and runs were already over the 10 ms limit of Workers Free.
- The channel cannot be left out altogether. A search result gives the views of one video, and only the channel's other uploads tell whether that is more than usual. Comparing with the field instead would favor large channels, close to a plain ranking by views.
- The cost is fewer videos, and a spike leaves the list when its channel is missing from the next search.
