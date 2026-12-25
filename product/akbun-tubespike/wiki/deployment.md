# Deployment

> Archived (deprecated) on 2026-12-25. Do not deploy this again: it would bring back the site and the cron. See [the decision](../knowledge/decisions/2026-12-archived.md).

Cloudflare builds and deploys this product by itself. Merging to `master` is the deployment. There is no server to manage and no GitHub Actions release job. A laptop is needed only for the first deployment.

## How a change reaches the site

The path from a merge to the live site:

```mermaid
flowchart LR
  A[Pull request] -->|GitHub Actions: verify| B[Merge to master]
  B --> C{Changed a watched path?}
  C -->|no| D[Nothing happens]
  C -->|yes| E[Cloudflare: npm run build]
  E --> F[npx wrangler deploy]
  F --> G[Page, Worker and cron are live]
```

| Change | Deploys? |
|---|---|
| `workspace/src`, `worker`, `public`, `package.json`, `wrangler.json` | Yes |
| `workspace/test`, `wiki`, `knowledge`, `README.md` | No |
| Any other product in the repository | No |
| A branch that is not merged | No |

One deployment replaces the page, the Worker code and the cron schedule together. It does not touch the API key or the collected videos.

A push of 20 or more commits, or of 3,000 or more changed files, builds whatever the paths say.

## First time setup

Done once, after this product is on `master`.

### 1. Create the Worker and the domain

Sign in with `npx wrangler login` if `npx wrangler whoami` says so, then deploy:

```bash
cd product/akbun-tubespike/workspace && npm ci && npm run deploy
```

This creates everything `wrangler.json` describes:

- the Worker, with `workers.dev` and preview addresses turned off
- the domain `tubespike.akbun.com`, with its DNS record and certificate
- the KV namespace and the cron

### 2. Connect GitHub

Workers & Pages, `akbun-tubespike`, Settings, Builds, Connect. Pick GitHub and the `portfolio` repository.

| Setting | Value |
|---|---|
| Git branch | `master` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Enable Preview builds | Off |
| Root directory (Path) | `product/akbun-tubespike/workspace` |
| Build watch paths, include | `product/akbun-tubespike/workspace/*`, in place of the default `*` |
| Build watch paths, exclude | `product/akbun-tubespike/workspace/test/*` |

With the default `*`, every commit to any product deploys this one again.

### 3. Add the API key

In Settings, Variables and Secrets, choose Add, set the type to **Secret**, name it `YOUTUBE_API_KEY`, paste the key and choose Deploy. [development.md](./development.md) explains how to get the key and the approval YouTube asks for before real data is shown.

- Use Secret, not Text. A Secret cannot be read back. Text stays readable, and the next deploy deletes it.
- Do not use "Build variables and secrets". The Worker cannot read those.

### 4. Restrict the key

Three limits, so that a leaked key does little harm. All of them are in the Google Cloud console.

1. API restrictions on the key: YouTube Data API v3 only.
2. Quotas of the YouTube Data API v3: Search Queries per day `60`, Queries per day `3000`. The Worker uses about 48 and 770. The quota is shared by the whole Google Cloud project.
3. Application restrictions on the key: Websites, with one made-up address that works as a second secret. The Worker has no fixed IP address, so the IP restriction does not fit, and the real domain is public, so anyone could send it.

Set up the third in this order, or collection stops in between:

1. Make an address nobody can guess, for example `https://<32 random characters>.akbun.com/`. Create no DNS record for it, and write it in no file.
2. Save it as the Secret `YOUTUBE_REFERER` of the Worker, in the same place as the key. `wrangler secret put` takes the name on the command line and asks for the value afterwards. A value typed as the name is visible to everyone who can open the Worker.
3. Wait for one successful run.
4. In the key, choose Websites and add the address followed by `*`.
5. Wait for the next run. If it fails with 403 and the reason in the logs is not `quotaExceeded`, set Application restrictions back to None.

### 5. Limit requests

In the Security rules of the `akbun.com` domain, add a rate limiting rule per IP address for `tubespike.akbun.com`.

### 6. Check it

1. The site opens. An empty list is normal at first.
2. Within about an hour, Settings, Trigger Events, View events shows a successful cron run. A new cron can take 15 minutes to start and 30 minutes to appear there.
3. One field has videos after the first run, and all 15 after about 7.5 hours.
4. After the second deployment, Storage still shows one KV namespace for this Worker.

## When something goes wrong

| Symptom | Where to look |
|---|---|
| Merged, but the site did not change | Deployments, View Build History. A failed build does not show on the pull request |
| Build fails on the name | The Worker name and `name` in `wrangler.json` differ |
| Build cannot find `wrangler.json` | Root directory is not `product/akbun-tubespike/workspace` |
| `YOUTUBE_API_KEY is not set` in the logs | Step 3 is missing, or the key was added as a build variable |
| `403 quotaExceeded` in the logs | The daily quota is used up. It resets at midnight Pacific time |
| Another `403` after restricting the key | `YOUTUBE_REFERER` differs from the address in the key, or was never saved |
| The list stopped updating | Workers Logs. The page keeps the last data for up to 7 days |

`npm run deploy` from a laptop also works later, for an urgent fix. The last deployment wins, so merge the same code to `master`, or the next merge replaces it.

To go back to an earlier version, open Deployments, choose the menu next to that version and choose Rollback. It takes effect without a build. Then revert the commit on `master`, or the next merge deploys the fault again.

## Check before merging

Bundle everything without an account and without uploading:

```bash
cd product/akbun-tubespike/workspace && npm run check
```
