---
type: Decision
title: Deploy as static files on Cloudflare
description: The source folder is uploaded as it is, with no build and no server code.
tags: [cloudflare, deployment]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T07:08:44Z }
sources:
  - id: billing
    resource: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
    title: Cloudflare Workers static assets, billing and limitations
---

# Deploy as static files on Cloudflare

## 결정

`workspace/wrangler.json` uploads `workspace/src` as static assets. There is no build, no Worker script and no release workflow. Features that need a server, such as a ranking, are left out.

## 이유

- The visitor's browser makes and draws the city, so the server only hands out files. The first visit is about 150 KB compressed, and riding asks for nothing more.
- Requests for static files are free and unlimited on the free plan.[^billing] Server code has a daily request limit, so one small server feature would tie the page to that limit.
- A build would only copy the folder.
