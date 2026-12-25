# Development

## Run and test

Run these in `workspace/`:

| Command | What it does |
|---|---|
| `npm run demo` | Puts made-up videos in the local KV. No key needed |
| `npm run dev` | Builds the page and serves it with the Worker on port 4325 |
| `npm test` | Runs the tests with a fake YouTube |
| `npm run check` | Builds the page and checks that the Worker bundles |

`npm run dev` does not rebuild when the page changes; run it again.

## The preview of a pasted link

KakaoTalk, Slack and others read the `og:` tags in `src/layouts/Page.astro` and the picture `public/share.png`. Addresses in them have to be whole, which is what `site` in `astro.config.mjs` is for. The picture is drawn, 1200 by 630, and shows no video thumbnail, because those belong to the channels.

Chat apps keep an old preview for a while. KakaoTalk forgets it after "초기화" in the [sharing debugger](https://developers.kakao.com/tool/debugger/sharing).

## Get a key

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project for this app only. YouTube requires one project per app. No billing account is needed.
2. Under APIs & Services, Library, enable YouTube Data API v3.
3. Under APIs & Services, Credentials, choose Create credentials, API key. Restrict it to YouTube Data API v3 and leave "Authenticate API calls through a service account" off.
4. Copy the key straight into Cloudflare, as described in [deployment.md](./deployment.md). Do not save it in a file, a chat or an issue.

What to know about the key:

- Google documents no expiry for it. It works until it is deleted, or until YouTube revokes it, which can happen when a project is unused for 90 days in a row. The cron keeps it in use.
- An IP restriction is not practical, because a Worker has no fixed outgoing address. The API restriction, a lowered daily quota and a secret referer limit the damage of a leak instead. [deployment.md](./deployment.md) step 4 sets them up.
- If it may have leaked, create a new key, replace the secret in Cloudflare, put the restrictions of step 4 on the new key, then delete the old one. Restrictions belong to a key and do not carry over.

## Get approval for the ratio

By default the YouTube API policies do not let an app calculate its own metrics from API data. "8 times the usual" is such a metric. Since June 2026 YouTube allows it for analytics apps that apply and accept an amendment. Do this before running the site with real data:

1. Read the [additional policies for derived metrics](https://developers.google.com/youtube/terms/derived-metrics-policy).
2. In the YouTube API quota and compliance form, choose "Analytics & Reporting" under "Use Cases, API Integration, and Feature Implementation".
3. Check the [branding guidelines](https://developers.google.com/youtube/terms/branding-guidelines). The page credits YouTube in text; add the official logo if the review asks for it.

## Deploy

Merging to `master` deploys. The setup in the Cloudflare dashboard, what triggers a deployment and how to roll back are in [deployment.md](./deployment.md).

## Security

| Risk | What prevents it |
|---|---|
| Key in the public repository | No step asks for a key file. `.dev.vars*` and `.env*` are ignored by git in case someone makes one |
| Key sent to visitors | Only the cron uses it. `/api/board` returns the stored board and nothing else |
| Key in logs | It travels in a header, not in the URL, and error messages carry only the status and reason |
| Visitors using up the quota | No request from a visitor reaches YouTube. The cron is the only caller |
| A script using up the free plan | The edge cache keeps repeated requests away from the 100,000 daily KV reads. They still count toward the 100,000 daily Worker requests of the account, which only the rate limiting rule protects. Nothing is billed on the free plan |
| Visitor addresses in logs | `invocation_logs` is off, because the about page says no visitor data is stored |
| Script injection through video titles | Titles are written as text, and `public/_headers` allows only the site's own scripts |

Anyone who can sign in to the Cloudflare account or push to master can deploy code that reads the secret, and so can a dependency that runs during the build. Review lockfile updates. Keep two-factor authentication on for Cloudflare, GitHub and Google.

## Caveats

- `/api/board` is cached for 5 minutes, locally too. After `npm run demo`, new sample data can take that long to show.
- `npm audit` reports issues in `svgo` and its parsers, which Astro pulls in. They run only while building this repository's own files. Update Astro when a fix is released; `npm audit fix --force` would downgrade it.
- After the first deploy, check that a failed cron run still shows its error with `invocation_logs` off.
- Workers Free allows 10 ms of CPU per run. On Cloudflare, 32 of the first 37 runs went over it, up to 37 ms, and none was stopped. Those runs made up to 48 requests; a run now makes 16. If the logs show `exceededCpu`, lower `CHANNELS` in `worker/collect.js`.
- Cloudflare's newer CLI, `cf`, reads `cloudflare.config.ts` instead of `wrangler.json`. This project stays on Wrangler, as the other products in this repository do. Before moving with `cf migrate`, confirm that `cf deploy` keeps a secret set in the dashboard; the documentation did not say so in December 2026.
- Workers Free allows 5 cron triggers per account. This uses one.
- Public statistics may be stored for 30 days at most. Do not commit collected data to git.
- Do not draw on thumbnails or crop them; YouTube requires them unmodified. That is why the ratio sits below the picture.
- The API has no Shorts flag. Videos of 3 minutes or less are treated as Shorts.
