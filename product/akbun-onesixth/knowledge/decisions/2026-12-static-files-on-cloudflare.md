---
type: Decision
title: Deploy as static files on Cloudflare
description: The source folder is uploaded as it is, with no build and no server code.
tags: [cloudflare, deployment]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T18:14:34Z }
sources:
  - id: billing
    resource: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
    title: Cloudflare Workers static assets, billing and limitations
---

## 결정

`workspace/wrangler.json` uploads `workspace/src` as static assets, the same way as akbun-bikenyc. There is no build, no Worker script and no release workflow.

## 이유

- Everything is computed in the visitor's browser, so the server only hands out files.
- Requests for static files are free and unlimited on the free plan.[^billing] Server code has a daily request limit, so one small server feature would tie the page to that limit.
- One way to deploy all pages of this kind means one set of steps to remember.
