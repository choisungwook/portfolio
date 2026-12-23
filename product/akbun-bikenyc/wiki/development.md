# Development

## Run

Serve the page on port 4391:

```bash
cd product/akbun-bikenyc/workspace && npm start
```

Any static server works. Opening the file directly does not, because browsers refuse ES modules from disk. The server must send `.json` as `application/json`, or the page stays at "loading".

## Test

Run the checks that CI runs:

```bash
python3 .github/scripts/verify.py product/akbun-bikenyc
```

`test/ride.test.mjs` covers the street network, physics, bridges, lights and finds. `test/budget.test.mjs` runs the real renderer on a stub WebGL context and fails when a view has too many triangles. It counts everything, without skipping hidden buildings. `test/camera.test.mjs` flies between the street and the map and fails when the camera jumps, turns too fast or leaves the street below the roofs. `test/pace.test.mjs` runs `pace.js` against made-up frame times. `test/design.test.mjs` fails when a design rule names a token or a function that is gone, when a part breaks a rule, or when a part is not listed.

Print the triangle count of every starting place:

```bash
cd product/akbun-bikenyc/workspace && SHOW=1 node --test test/budget.test.mjs
```

## Check a change by eye

URL parameters:

| Parameter | Effect |
|---|---|
| `place=Times Square` | Starts at one of `PLACES` |
| `hour=21` | Time of day, 0 to 24 |
| `q=Low` | Picture quality |
| `still` | No loop. Nothing is drawn until `app.draw()` is called |

`window.app` holds the running state. `app.step(5)` moves the world on by five seconds without drawing, and `app.draw()` draws one frame, waits for it and returns the time, the triangles and any WebGL error. `app.look()` returns the brightness and colour of a frame, and `await app.audit()` compares every starting place with `design/pictures.jsonl`. `design.html?part=bus` shows one part alone.

## Load safety

An early version with ten million wall vertices and an unpaced loop was running when the development machine froze. After any change to geometry or shaders:

1. Run the budget test. It needs no GPU.
2. Open the page with `still` in a small window and call `app.draw()` once.
3. Only then let the loop run.

Do not raise the limits in `budget.test.mjs` to make it pass.

## Deploy

Cloudflare uploads `workspace/src` as static files on every push to master that changes the workspace. There is no build, no server code and no GitHub Actions release job. `workspace/wrangler.json` names the project and the folder.

First time setup, once:

1. Cloudflare dashboard, Workers & Pages, Create application, GitHub.
2. Pick `choisungwook/portfolio`.
3. Fill in the setup page. Path is under Advanced settings:
   - Project name: `akbun-bikenyc`. It must match `name` in `wrangler.json`, or the build fails
   - Build command: leave empty
   - Deploy command: `npx wrangler@4 deploy`
   - Enable Preview builds: off, so that other branches do not start builds
   - Path: `product/akbun-bikenyc/workspace`. With `/`, `wrangler.json` is not found
4. Deploy. The setup page has no branch field, so open Settings, Build and check that Git branch is `master`. If it is not, change it and run the build again.
5. In the same place, Build watch paths:
   - Include: `product/akbun-bikenyc/workspace/*`, in place of the default `*`
   - Exclude: `product/akbun-bikenyc/workspace/test/*`
6. Open the `workers.dev` address and ride once.
7. Settings, Domains & Routes, Add, Custom Domain: `bikenyc.akbun.com`. Cloudflare writes the DNS record and issues the certificate.

Without the watch paths every commit anywhere in the repository deploys this page again.

Check what would be uploaded, without an account and without uploading:

```bash
cd product/akbun-bikenyc/workspace && npx wrangler@4 deploy --dry-run
```

### Cost

The page runs in the visitor's browser. Cloudflare only sends the files, about 150 KB compressed on a first visit, and nothing while riding. Requests for static files are free and unlimited on the free plan. Adding a Worker script would change that, because its requests count against a daily limit.

## Caveats

- `signalAt` in `plan.js` and the lamp shader work out the same light. Change both.
- `facade.js` holds the window layout in JavaScript and in GLSL. Change both.
- `cast` and other GLSL reserved words fail only when the shader compiles, which the stub context does not do. Load the page after shader edits.
- The near plane grows with height above the bike, not above sea level. Otherwise the handlebars vanish on a bridge.
- Sound starts at the first key or click, because browsers block it before that.
- A broken deployment does not show on the pull request. Look at the build in the Cloudflare dashboard after a merge.
