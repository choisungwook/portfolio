# akbun-tubespike

> **Archived (deprecated) on 2026-12-25.** The source stays for reference and gets no further changes. The rest of this page describes the product as it ran. The reason is in [knowledge/decisions](./knowledge/decisions/2026-12-archived.md).

A web page that lists YouTube videos watched far more than their channel usually gets, so you can see which fields and which videos are taking off. A click opens the video on YouTube.

The name leaves out "YouTube" on purpose: the YouTube branding guidelines forbid it in an application name.

## What it does

| Feature | How it works |
|---|---|
| Spike | Views divided by the median views of the channel's other recent uploads. Shown from 2 times and 5,000 views |
| Country | Channels from South Korea, the United States, Japan and Europe, and channels that give no country |
| Period | Uploaded within 1, 2, 3, 7, 14 or 30 days |
| Field | 15 fields in a menu, each with the number of videos it would show |
| Format | Regular videos and Shorts are compared separately, and listed together or one at a time |
| Sort | By spike, by views or newest first |
| List | One video per row, 7 per page |
| Sharing | The filters are kept in the URL |
| Theme | Light and dark from the system setting |

## Quick start

No key is needed to look at the page. Fill the local store with made-up videos and start the site on port 4325:

```bash
cd product/akbun-tubespike/workspace && npm install && npm run demo && npm run dev
```

Real data needs a free YouTube Data API key, which is entered in the Cloudflare dashboard and never stored in this repository. [wiki/development.md](./wiki/development.md) covers the key and the approval YouTube asks for.

## Deployment

Cloudflare deploys by itself when a merge to `master` changes `workspace/`. The one-time setup in the Cloudflare dashboard, including the paths that trigger a deployment, is in [wiki/deployment.md](./wiki/deployment.md).

## Cost

Free. A run every 30 minutes uses 48 of the 100 daily searches and about 770 of the 10,000 daily units of the YouTube Data API, and runs on Cloudflare Workers Free. Its CPU time has gone over the 10 ms limit without a run being stopped; see `wiki/development.md`.

## Directory layout

| Directory | Description |
|---|---|
| `workspace/src/` | The page: Astro, plain CSS and plain JavaScript |
| `workspace/worker/` | The Cloudflare Worker that collects videos and serves `/api/board` |
| `workspace/scripts/` | Fills the local store with made-up data |
| `workspace/test/` | Tests that need no browser, network or key |
| `wiki/` | Project notes to read before changing anything |
| `knowledge/` | Decisions and their reasons |
