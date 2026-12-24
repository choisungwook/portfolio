# Development

## Run and test

Start the page on <http://localhost:4320> (`PORT` changes it):

```bash
cd product/akbun-onesixth/workspace
npm run dev
```

Run the tests the way CI does:

```bash
python3 .github/scripts/verify.py product/akbun-onesixth
```

| Test | Fails when |
|---|---|
| `journey.test.js` | Gravity, landing from any side, strides, ring, launch or random input go wrong |
| `camera.test.js` | The camera jumps, jerks or touches the ground anywhere in the loop |
| `budget.test.js` | The page needs more memory, triangles or dots than a phone can bear, or a frame makes buffers |
| `page.test.js` | A hint, an id or a translation is missing, the formula does not show, or a module is not preloaded |

`test/pilot.js` plays the whole loop by itself. Nothing in node compiles GLSL, so open the page after changing `shaders.js`; a failed program names itself on the waiting screen.

## Look at one place

`?at=near`, `?at=moon` and `?at=ring` start there. `?lang=ko` or `?lang=en` picks the words. In the console, `onesixth` moves the world without waiting for the screen.

Stop the loop, run for two seconds with the up key held, and draw that frame:

```js
onesixth.held.add('up');
onesixth.run(2);
onesixth.play();
```

## Check Safari's engine

Phones run WebKit, whose memory differs from Chromium's for the same page. Without a phone or a simulator, load the page in a `WKWebView` 390 by 844 points and read the memory of its process with `footprint`. One round of the loop stayed between 127 and 140 MB, at 60 frames a second on an Apple M4.

## Caveats

- A new file in `js/` needs a `modulepreload` line in `index.html`.
- `HALF` in `shaders.js` and the grid in `render.js` must agree, and `HALF` must be a multiple of 4, or gaps open between the nested grids.
- `Ground.height()` and `broad()` in the `land` shader compute the same surface twice. Change both.
- Keep `flat` out of the shaders: Safari may copy index buffers to support it.
- Browsers hold back animation frames in a window out of sight. Measure speed only in a visible one.
- A broken deployment does not show on the pull request. Look at the build in the Cloudflare dashboard after a merge.

## Deploy

Cloudflare uploads `workspace/src` as static files on every push to master that changes the workspace. There is no build, no server code and no GitHub Actions release job. `workspace/wrangler.json` names the project and the folder.

First time setup, once:

1. From the repository root, run `cd product/akbun-onesixth/workspace && npx wrangler@4 deploy`. This creates the Worker and, from `routes` in `wrangler.json`, the domain `onesixth.akbun.com` with its DNS record and certificate. `workers.dev` and preview addresses are turned off there too.
2. Open `https://onesixth.akbun.com` on a phone and fly to the Moon once.
3. Cloudflare dashboard, Workers & Pages, `akbun-onesixth`, Settings, Builds, Connect. Pick GitHub and `choisungwook/portfolio`.
4. Fill in the build settings:
   - Git branch: `master`
   - Build command: leave empty
   - Deploy command: `npx wrangler@4 deploy`
   - Enable Preview builds: off, so that other branches do not start builds
   - Root directory (Path): `product/akbun-onesixth/workspace`. With `/`, `wrangler.json` is not found
   - Build watch paths, include: `product/akbun-onesixth/workspace/*`, in place of the default `*`
   - Build watch paths, exclude: `product/akbun-onesixth/workspace/test/*`

Without the watch paths every commit anywhere in the repository deploys this page again.

Check what would be uploaded, without an account and without uploading:

```bash
cd product/akbun-onesixth/workspace && npx wrangler@4 deploy --dry-run
```

### Cost

The page runs in the visitor's browser. Cloudflare only sends the files, about 60 KB compressed on a first visit, and nothing afterwards. Requests for static files are free and unlimited on the free plan. Adding a Worker script would change that, because its requests count against a daily limit.
