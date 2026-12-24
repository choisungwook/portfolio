# akbun-downwhale

Somebody in a whale suit rides a snowboard down one whole mountain, in the browser: from Blowhole Peak above the clouds in the afternoon to the lights of the harbour at dusk. A ride takes about a minute and a half. Carve, jump off the ramps, grab the board and spin, and glide through deep snow in between. A little map shows the line ridden and how much is left. Steer with the keys, by touch, or by leaning in front of a camera. A chairlift takes you up again.

A storyteller says a dozen short lines on the way, in English. All words on the screen are in Korean, English, Japanese or Chinese; the globe on the title changes the language.

There is no library or font in here, and no image but the one that chat apps show for a link. Every shape, texture, sound but the voice, and the reading of the camera is computed by the page. The voice was recorded ahead with a speech model.

## Directory layout

| Directory | Description |
|---|---|
| `workspace/src/` | The page: HTML, CSS and plain JavaScript modules, no build step |
| `workspace/test/` | Tests that run on node without a browser |
| `workspace/voice/` | The narration script and the program that records it. Not uploaded |
| `wiki/` | Architecture, development notes and the feature map |
| `knowledge/` | Decision records |

## Quick start

Start the static server and open <http://localhost:4319>:

```bash
cd workspace
npm run dev
```

Run the tests:

```bash
npm test
```

## Controls

| Key | Touch | Body | What it does |
|---|---|---|---|
| `←` `→` or `A` `D` | Slide a finger sideways | Lean | Carve, and spin in the air |
| `space`, `↑`, `W` or `enter` | Tap or flick up | Both arms up | Jump |
| `Z` in the air | Press and hold | Crouch | Indy: back hand, toe edge |
| `X` in the air | Hold and slide left | | Melon: front hand, heel edge |
| `S` in the air | Hold and slide right | | Method: the board pulled up behind |
| `C` or `V` in the air | Hold and slide up or down | | Nose or tail grab |
| `↓` or `S` | Slide down | Bend your knees | Get low and go faster |
| `shift` | | Hold both arms up | Brake |
| `R` | | | Back to the peak |
| `M` | Sound button | | Music off, then all sound off |

Let go of the board before landing, or the landing gets shaky. With no input at all the board still finds its way to the harbour, in about 82 seconds.

## Deployment

Cloudflare serves `workspace/src` as static files, with no build and no server code. The steps for setting that up, including the build watch paths that keep other products from triggering it, are in [wiki/development.md](./wiki/development.md).

## Rights

No font, image or library from elsewhere is sent with the page, and the voice is nobody's. [wiki/rights.md](./wiki/rights.md) lists where every part comes from.

## Requirements

A browser with WebGL2 and a graphics card that can render to half-float textures. iPhone and iPad Safari are meant to work and start with a lighter picture. The resolution lowers itself when frames come too slowly. The camera needs `https` or `localhost`, and a moment with nobody in the picture so the page can remember the empty room.
