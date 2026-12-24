---
type: Decision
title: Use the official API with a key, not RSS or scraping
description: Every way to read YouTube without a key breaks its terms, and the official API is free at this size.
tags: [youtube, policy]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T03:15:44Z }
sources:
  - id: robots
    resource: https://www.youtube.com/robots.txt
    title: YouTube robots.txt
  - id: terms
    resource: https://www.youtube.com/t/terms
    title: YouTube Terms of Service
  - id: quota
    resource: https://developers.google.com/youtube/v3/determine_quota_cost
    title: YouTube Data API quota
---

## Decision

Collect only through YouTube Data API v3, with a key kept as a Worker secret. Do not add an RSS or page-scraping source.

## Reason

- The wish was to need no key because the data is public. The channel feed `/feeds/videos.xml` does answer without one and includes view counts, but robots.txt disallows it for all crawlers.
- The YouTube terms forbid automated access except for search engines that follow robots.txt or with written permission. Being public does not change that.
- Avoiding bot detection is only a problem for those routes. With the API there is nothing to avoid, only a quota.
- The search quota is 100 calls a day in its own bucket; everything else shares 10,000 units a day.
- The `mostPopular` chart is no substitute. Since July 2025 it covers only music, movies and gaming.
