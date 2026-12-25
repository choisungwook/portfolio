---
type: Decision
title: Archive the Cloudflare version
description: Collection kept going over the free CPU limit, so scheduled collection fits a Claude scheduled task better.
tags: [cloudflare, architecture]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-25T09:00:00Z }
---

## Decision

The product is archived. The code stays for reference. If collecting continues, it runs as a Claude scheduled task, not as a Worker cron. That task does not exist yet.

## Reason

- Workers Free allows 10 ms of CPU time per cron run. Without comments and with ten channels, ten runs averaged 16.9 ms and all were over the limit. No run was stopped, but Cloudflare may stop one that keeps going over.
- Cutting the work further costs results. Across the same ten fields the list went from 304 to 135 videos, and one field became empty. The search words and window differ between rounds, so not all of that comes from fewer channels.
- A scheduled task has no CPU limit of that kind, so the channel count need not follow it.

The other decisions here still explain the calculation: the ratio, the median, the format split and the approval YouTube asks for apply wherever the collection runs.
