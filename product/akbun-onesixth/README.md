# akbun-onesixth

One Sixth is a walk to the Moon, alone, in the browser. You drift through space with nothing under you, until the Moon takes hold and sets you down. There you run in long bounds at a sixth of your weight, plant your flag, and leave from a ring of lamps with one great leap. Then you drift again.

A quiet voice speaks eleven short lines on the way, in English, with the words on the screen in Korean, English, Japanese or Chinese.

There is no library or font, and no image but the one that chat apps show for a link: every shape, texture and sound but the voice is computed by the page. The voice was recorded ahead with a speech model.

## Directory layout

| Directory | Description |
|---|---|
| `workspace/src/` | The page: HTML, CSS and plain JavaScript modules, no build step |
| `workspace/voice/` | The narration script and the program that records it. Not deployed |
| `workspace/testkit/` | The pose sheet: every moment of the traveller side by side. Not deployed |
| `workspace/test/` | Tests that run on node without a browser |
| `wiki/` | Architecture, development notes and the feature map |
| `knowledge/` | Decision records |

## Quick start

Start the static server and open <http://localhost:4320>:

```bash
cd workspace
npm run dev
```

Run the tests:

```bash
npm test
```

## Controls

| Key | Touch | In space | On the Moon |
|---|---|---|---|
| `space` | Round button, or a second finger | Push yourself on | Jump. In time with the boots, a longer stride. In the ring, hold and let go to leave |
| `←` `→` or `A` `D` | Drag sideways | Turn | Turn |
| `↑` `↓` | Drag up and down | Tip | `↑` runs. With a finger, push up and hold |
| `W` | | Push yourself on | Run |
| `S` or `shift` | | Slow down | |
| `F` | Flag button | | Plant the flag, or take it back |
| `M` | Speaker button | Sound | Sound |
| `R` | | Start again | Start again |

A mouse can drag too. The first trip to the Moon takes about a minute and a half.

## Deployment

Cloudflare serves `workspace/src` as static files, with no build and no server code. The steps for setting that up are in [wiki/development.md](./wiki/development.md).

## Requirements

A browser with WebGL2, on a computer or a phone. The resolution lowers itself when frames come too slowly.
