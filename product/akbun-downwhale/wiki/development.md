# Development

## Run and test

Start the page on <http://localhost:4319> (`PORT` changes it):

```bash
cd product/akbun-downwhale/workspace
npm run dev
```

Run the tests the way CI does:

```bash
python3 .github/scripts/verify.py product/akbun-downwhale
```

The tests ride the mountain with no input, with full lock to each side and with twelve seeds of random input, and fail when the board gets stuck, leaves the run or sinks into the snow. Run them after any change to `mountain.js` or `ride.js`.

What the other tests hold:

- `camera.test.js` films whole rides and fails when the picture jumps, turns too fast, passes through the rider or loses the rider at the side of a phone
- `tricks.test.js` measures that each grab reaches the board, and what a hold and a late release do
- `suit.test.js` looks at the rider from outside in every pose: a broad fluke over the head, a round trunk, and no cloth stretched between the limbs
- `quality.test.js` counts the bytes sent to a make-believe graphics card, and replays pages that were ended, power saving and turned phones
- `main.test.js`, `loss.test.js` and `start.test.js` run `main.js` in a make-believe page from `testkit/`: the whole evening, the picture lost at any moment, and starting after a failure
- `controls.test.js` covers fingers, resolution and the camera's opening and standing still

Focus, sound and the look of things have no test, so try them in a browser.

## Look at one place

`?s=2700` starts the ride 2700 m down. In the console, `downwhale` moves the world without waiting for the screen, which also works in a hidden window.

`?level=2` shows the picture of one quality level, 0 to 3, and is not remembered.

Stop the loop, go to the wood, ride on for two seconds while turning right, and draw that frame:

```js
downwhale.pause();
downwhale.jumpTo(2700);
downwhale.held.add('right');
downwhale.run(2);
```

## Caveats

- A browser holds back animation frames in a window out of sight. Measure speed only in a visible one.
- `test/shapes.test.js` checks that shader templates are whole, but only a browser compiles GLSL. Open the page after changing `shaders.js`; a failed program names itself on the waiting screen.
- Anything that stands on the mountain must be placed in `furnish()` or `Renderer.place()` and registered with `addObstacle()` if it can be hit.
- The camera needs `https` outside `localhost`.
- Look at memory in WebKit, not in Chrome. Without an iPhone, a `WKWebView` of 390 by 844 on a Mac runs the same engine; add up the footprint of its web content and GPU processes.
- Killing a browser during a test looks like a page that failed, so the next one starts a level lower. Remove `downwhale.guard` from `localStorage` to start fresh.
- A broken deployment does not show on the pull request. Look at the build in the Cloudflare dashboard after a merge.

## Deploy

Cloudflare uploads `workspace/src` as static files on every push to master that changes the workspace. There is no build, no server code and no GitHub Actions release job. `workspace/wrangler.json` names the project and the folder.

First time setup, once:

1. Cloudflare dashboard, Workers & Pages, Create application, GitHub.
2. Pick `choisungwook/portfolio`.
3. Fill in the setup page. Path is under Advanced settings:
   - Project name: `akbun-downwhale`. It must match `name` in `wrangler.json`, or the build fails
   - Build command: leave empty
   - Deploy command: `npx wrangler@4 deploy`
   - Enable Preview builds: off, so that other branches do not start builds
   - Path: `product/akbun-downwhale/workspace`. With `/`, `wrangler.json` is not found
4. Deploy. The setup page has no branch field, so open Settings, Build and check that Git branch is `master`. If it is not, change it and run the build again.
5. In the same place, Build watch paths:
   - Include: `product/akbun-downwhale/workspace/*`, in place of the default `*`
   - Exclude: `product/akbun-downwhale/workspace/test/*`
6. Open the `workers.dev` address, ride once, and check that "Steer by camera" asks for the camera. Do the same once on an iPhone.
7. Settings, Domains & Routes, Add, Custom Domain: `downwhale.akbun.com`. Cloudflare writes the DNS record and issues the certificate.

Without the watch paths every commit anywhere in the repository deploys this page again.

Check what would be uploaded, without an account and without uploading:

```bash
cd product/akbun-downwhale/workspace && npx wrangler@4 deploy --dry-run
```

### Cost

The page runs in the visitor's browser. Cloudflare only sends the files, about 80 KB compressed on a first visit, and nothing while riding. Requests for static files are free and unlimited on the free plan. Adding a Worker script would change that, because its requests count against a daily limit.
