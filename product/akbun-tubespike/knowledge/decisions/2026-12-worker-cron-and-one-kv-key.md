---
type: Decision
title: Collect with a Worker cron into one KV key
description: Fits the free plan and keeps collected data out of git.
tags: [cloudflare, architecture]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T03:15:44Z }
status: deprecated
superseded_by: /decisions/2026-12-archived.md
---

## Decision

A Worker cron refreshes one field every 30 minutes and writes one KV value. The page is a static Astro build that loads that value once and filters in the browser.

## Reason

- Committing collected JSON from GitHub Actions would keep public statistics in git history past the 30 days YouTube allows. A KV value can expire.
- Workers Free allows 50 requests a run, enough for one field but not for all of them.
- One writer and about 200 KB in total make a database unnecessary. One value also lets every filter show its count without another request.
- R2 behind the CDN was considered. It would work, but it bills usage past its free allowance, and one small value that expires by itself fits KV better.
- The edge cache is used from code with the Cache API. The `cache` setting in `wrangler.json` looks simpler, but it makes static files count toward the daily Worker requests, which are free and unlimited without it, and it keys on the query string.
