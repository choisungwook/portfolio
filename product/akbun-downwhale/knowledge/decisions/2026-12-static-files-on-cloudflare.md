---
type: Decision
title: Deploy as static files on Cloudflare
description: The source folder is uploaded as it is, with no build and no server code.
tags: [cloudflare, deployment]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T05:30:10Z }
sources:
  - id: billing
    resource: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
    title: Cloudflare Workers static assets, billing and limitations
---

## 결정

`workspace/wrangler.json` uploads `workspace/src` as static assets. The same file names the custom domain, so the first deployment creates it. There is no build, no Worker script and no release workflow.

## 이유

- The visitor's browser makes the mountain, the sound and the body reading, so the server only hands out files. The camera picture never leaves the page, and there is no server it could go to.
- Requests for static files are free and unlimited on the free plan.[^billing] Server code has a daily request limit, so one small server feature would tie the page to that limit.
- The camera works only on `https`, and Cloudflare issues the certificate for the domain.
- With the domain in `wrangler.json`, a deployment from a laptop and one from the GitHub connection give the same result, and nothing about the address lives only in the dashboard.
