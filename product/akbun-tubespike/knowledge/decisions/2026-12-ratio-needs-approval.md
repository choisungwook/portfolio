---
type: Decision
title: The ratio needs approval from YouTube
description: A metric calculated from API data is forbidden by default and allowed after accepting an amendment.
tags: [youtube, policy]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T03:15:44Z }
sources:
  - id: policy
    resource: https://developers.google.com/youtube/terms/developer-policies
    title: YouTube API Services Developer Policies
  - id: derived
    resource: https://developers.google.com/youtube/terms/derived-metrics-policy
    title: Additional policies for derived metrics and data storage
---

## Decision

Build around the ratio, and make applying for the derived metrics amendment a step before running with real data. Say on every page that the ratio is not a YouTube figure.

## Reason

- Developer policy III.E.4 forbids using API data to create new metrics. The amendment for analytics apps allows ratios, rankings across channels and custom categories.
- The ratio is the point of the product. A list sorted by raw views only shows channels that are always big.
- If the application is refused, the site must drop the ratio or stay offline.
