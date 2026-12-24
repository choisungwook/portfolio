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
| `narrator.test.js` | A line comes at the wrong time or over another, or script, recordings and words on the screen differ |
| `share.test.js` | A pasted link would show no title, no picture or one of another size |
| `poses.test.js` | A hand jumps, the hands fold on leaving, the staff leaves the hands, a push is not felt, or the suit costs too much to make |
| `sound.test.js` | The sound does not come back after another app, in any of the ways Safari is known to lose it |
| `page.test.js` | A hint, an id or a translation is missing, the formula does not show, or a module is not preloaded |

`test/pilot.js` plays the whole loop by itself. Nothing in node compiles GLSL, so open the page after changing `shaders.js`; a failed program names itself on the waiting screen.

## The preview of a pasted link

KakaoTalk, Slack and others read the `og:` tags in the head of `index.html` and the picture `share.jpg`. They run no script, so the tags are written there and only in Korean, and every address in them is whole. `share.test.js` compares the tags with the picture.

The picture is 1200 by 630: the title without its words and buttons, cut to the astronaut and the Moon.

Chat apps keep an old preview for a while. KakaoTalk forgets it after "초기화" in the [sharing debugger](https://developers.kakao.com/tool/debugger/sharing).

## Record the narration

`voice/lines.json` holds the voice, and for each line the words, the mood and the seed. Recording needs a Mac with Apple silicon, about 7 GB of free memory, `ffmpeg` and [uv](https://docs.astral.sh/uv/). The model (3 GB) is fetched the first time.

Record two lines again; without names, all of them:

```bash
cd product/akbun-onesixth/workspace/voice
uv run --no-project --python 3.12 --with mlx-audio==0.6.13 --with soundfile --with numpy python speak.py open run
```

Change the words in `src/js/words.js` and the length in `src/js/narrator.js` too; the tests compare them. The model invents the voice anew for every line, so listen to all of them in a row afterwards. Another seed gives another reading.

## The pose sheet

![Every moment of the traveller, from behind, from the side and from the front](pose-sheet.jpg)

Open <http://localhost:4320/testkit/sheet.html> while the development server runs. It draws the moments of `testkit/moments.js` with the renderer of the game. `?only=flag,leaving` shows some of them, larger. Look at it after changing `poses.js` or the suit, and replace the picture above.

To change how the traveller stands, change a row of `POSES`. For a new pose, add a row, say in `moment()` when it is asked for, and add it to `testkit/moments.js`.

## Add a language

Add it to `LANGUAGES` and `WORDS` in `js/words.js`, and its three sentences to `SAY` in `index.html`. The tests name what is missing. The recordings stay English.

## Look at one place

`?at=near`, `?at=moon` and `?at=ring` start there. `?lang=` with `ko`, `en`, `ja` or `zh` picks the words. In the console, `onesixth` moves the world without waiting for the screen.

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

The page runs in the visitor's browser. Cloudflare only sends the files, about 70 KB compressed for the page and 390 KB for the voice on a first visit, and little afterwards. Requests for static files are free and unlimited on the free plan. Adding a Worker script would change that, because its requests count against a daily limit.
