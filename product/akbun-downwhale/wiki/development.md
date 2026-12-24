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

The tests ride the mountain with no input, with full lock to each side and with twelve seeds of random input, and fail when the board gets stuck, leaves the run or sinks into the snow. They also fail when a ride takes much more or less than a minute and a half, or when a ramp throws nobody. Run them after any change to `mountain.js` or `ride.js`.

What the other tests hold:

- `camera.test.js` films whole rides and fails when the picture jumps, turns too fast, passes through the rider or loses the rider at the side of a phone
- `tricks.test.js` measures that each grab reaches the board, and what a hold and a late release do
- `poses.test.js` checks which pose each moment asks for, that no elbow jumps and no arm is wrung between any two poses, that the face looks where the ride goes and the hands stay out, low and with the palms down, and plays one jump frame by frame so that no hand or leg snaps
- `map.test.js` checks where the little map puts the rider, what it says, and that it hardly ever touches the page
- `main.test.js` also counts the texts on the screen: never two at once, and none for over 40% of a ride
- `words.test.js` compares the four languages and fails when the page asks for a text that is missing
- `narrator.test.js` compares script, recordings, lengths and words, and listens to a whole ride for the order of the story
- `share.test.js` checks the tags and the picture that chat apps show for a link
- `own.test.js` fails when a font, a picture, a sound, a library or an outside address gets into the page
- `suit.test.js` looks at the rider from outside in every pose: a broad fluke over the head, a round trunk, and no cloth stretched between the limbs
- `quality.test.js` counts the bytes sent to a make-believe graphics card, and replays pages that were ended, power saving and turned phones
- `main.test.js`, `loss.test.js` and `start.test.js` run `main.js` in a make-believe page from `testkit/`: the whole evening, the picture lost at any moment, and starting after a failure
- `sound.test.js` lets the sound fail in the ways that were reported of phones, and expects it back
- `controls.test.js` covers fingers, resolution and the camera's opening and standing still

Focus, how things sound and how they look have no test, so try them in a browser.

## Look at one place

`?s=1100` starts the ride 1100 m down. In the console, `downwhale` moves the world without waiting for the screen, which also works in a hidden window.

`?lang=ja` shows the page in one language, and is not remembered.

`?level=2` shows the picture of one quality level, 0 to 3, and is not remembered.

Stop the loop, go to the wood, ride on for two seconds while turning right, and draw that frame:

```js
downwhale.pause();
downwhale.jumpTo(1100);
downwhale.held.add('right');
downwhale.run(2);
```

## The character sheet

![Every pose of the rider, from the front and from behind](character-sheet.webp)

Open <http://localhost:4319/testkit/sheet.html> while the development server runs. It draws every pose of `poses.js` and every grab of `tricks.js` with the renderer of the game, so what it shows is what a ride shows. From the left, the first two rows are cruise, fast, left on the heels, right on the toes, deep snow and the top; the next two are pop, float, reach, land, tail first and the harbour; the last has the five grabs and the back. Look at it after changing those files or the rider's shape, and replace the picture above. `?plain` leaves the words out, and `?near` shows the arms and hands from close by.

To change how the rider stands, change a row of `POSES`. To add a pose, add a row and say in `moment()` when it is asked for, then add it to `testkit/sheet.js`.

The sheet and its picture are for development. Only `workspace/src` is uploaded.

## Record the narration

`workspace/voice/lines.json` holds the voice, and for each line the words, the mood and the seed. Recording needs a Mac with Apple silicon, about 7 GB of free memory, `ffmpeg` and [uv](https://docs.astral.sh/uv/). The model (3 GB) is fetched the first time.

Record two lines again; without names, all twelve:

```bash
cd product/akbun-downwhale/workspace/voice
uv run --no-project --python 3.12 --with mlx-audio==0.6.13 --with soundfile --with numpy python speak.py start home
```

Change the words in `src/js/words.js`, in all languages, and the length in `src/js/narrator.js` too; the tests compare them. The model invents the voice anew for every line, so listen to all of them in a row afterwards. Another seed gives another reading.

## The preview of a pasted link

KakaoTalk, Slack and others read the `og:` tags in the head of `index.html` and the picture `share.jpg`. They run no script, so the tags are written there and only in Korean, and every address in them is whole. `share.test.js` compares the tags with the picture.

The picture is 1200 by 630: a frame of the game at sunset, during a jump some 1090 m down, with the logo over it. Hide the texts and the map before taking a new one.

Chat apps keep an old preview for a while. KakaoTalk forgets it after "초기화" in the [sharing debugger](https://developers.kakao.com/tool/debugger/sharing).

## Caveats

- A browser holds back animation frames in a window out of sight. Measure speed only in a visible one.
- `test/shapes.test.js` checks that shader templates are whole, but only a browser compiles GLSL. Open the page after changing `shaders.js`; a failed program names itself on the waiting screen.
- Anything that stands on the mountain must be placed in `furnish()` or `Renderer.place()` and registered with `addObstacle()` if it can be hit.
- The camera needs `https` outside `localhost`.
- `AudioContext.state` is not to be trusted after the page was away. Go through `back()` and `touched()` in `sound.js`, and try it on an iPhone: start, go to another app, come back, touch once.
- Look at memory in WebKit, not in Chrome. Without an iPhone, a `WKWebView` of 390 by 844 on a Mac runs the same engine; add up the footprint of its web content and GPU processes.
- Killing a browser during a test looks like a page that failed, so the next one starts a level lower. Remove `downwhale.guard` from `localStorage` to start fresh.
- A broken deployment does not show on the pull request. Look at the build in the Cloudflare dashboard after a merge.

## Deploy

Cloudflare uploads `workspace/src` as static files on every push to master that changes the workspace. There is no build, no server code and no GitHub Actions release job. `workspace/wrangler.json` names the project and the folder.

First time setup, once:

1. From the repository root, run `cd product/akbun-downwhale/workspace && npx wrangler@4 deploy`. This creates the Worker and, from `routes` in `wrangler.json`, the domain `downwhale.akbun.com` with its DNS record and certificate. `workers.dev` and preview addresses are turned off there too.
2. Open `https://downwhale.akbun.com`, ride once, and check that "Steer with camera" asks for the camera. Do the same once on an iPhone.
3. Cloudflare dashboard, Workers & Pages, `akbun-downwhale`, Settings, Builds, Connect. Pick GitHub and `choisungwook/portfolio`.
4. Fill in the build settings:
   - Git branch: `master`
   - Build command: leave empty
   - Deploy command: `npx wrangler@4 deploy`
   - Enable Preview builds: off, so that other branches do not start builds
   - Root directory (Path): `product/akbun-downwhale/workspace`. With `/`, `wrangler.json` is not found
   - Build watch paths, include: `product/akbun-downwhale/workspace/*`, in place of the default `*`
   - Build watch paths, exclude: `product/akbun-downwhale/workspace/test/*`

Without the watch paths every commit anywhere in the repository deploys this page again.

Check what would be uploaded, without an account and without uploading:

```bash
cd product/akbun-downwhale/workspace && npx wrangler@4 deploy --dry-run
```

### Cost

The page runs in the visitor's browser. Cloudflare only sends the files, about 80 KB compressed for the page and 290 KB for the voice on a first visit, and little afterwards. Requests for static files are free and unlimited on the free plan. Adding a Worker script would change that, because its requests count against a daily limit.
