# Architecture

One page, plain ES modules, WebGL2 and Web Audio used directly.

## Modules

| File | Job | Needs a browser |
|---|---|---|
| `js/mountain.js` | The height function, its baked grid, places, ramps, and where trees, rocks, houses and pylons stand | no |
| `js/ride.js` | The board: carving, deep snow, jumps, holds, landings, bumps, coming to rest | no |
| `js/poses.js` | The pose sheet: how the rider stands at each moment, as numbers, and which pose a moment asks for | no |
| `js/tricks.js` | The grabs: hand, place on the board, pose, key, and the name of a trick | no |
| `js/camera.js`, `js/spring.js` | The views, the way from one to the next, and the curtain before a cut | no |
| `js/picture.js` | The renderer's life: made, taken away by the browser, made again | no |
| `js/quality.js` | Quality levels, and `Guard`, which remembers a page that did not survive | no |
| `js/body.js` | `Stance` reads a stance from 64 by 48 pictures; `Body` owns the camera | only `Body` |
| `js/light.js` | Sun, sky, haze and exposure for a place on the way down | no |
| `js/meshes.js` | All shapes and textures; `skin()` wraps distance fields in a smooth skin with bone weights | no |
| `js/rider.js` | The rider in the whale suit with a whale for a hood: mesh and pose. Also the penguin and the gull | no |
| `js/shaders.js` | All GLSL. `AIR` (sky, haze, cloud) and `LIT` (shadows, lamps) are shared by every surface | no |
| `js/gl.js`, `js/render.js` | WebGL helpers, and the passes of one frame | yes |
| `js/snow.js` | Tracks in the snow and flying powder | no |
| `js/sound.js` | Wind, snow, landings, bell and the generated music | yes |
| `js/fingers.js` | Which finger steers, which one holds the board, and what counts as a tap | no |
| `js/pace.js` | Resolution from the time frames take | no |
| `js/map.js` | The little map: the run, the line ridden, the place and the per cent left | no |
| `js/words.js` | Everything the page says, in four languages, and how a text becomes HTML for keys, fingers or the body | no |
| `js/narrator.js` | The storyteller: twelve lines, when each is said, and the silence between | no |
| `js/ui.js`, `js/main.js` | Words and icons, and the loop with the states | yes |

## Coordinates

`s` is metres down the mountain and world `z = -s`. `x` is across. `centre(s)` is the middle of the run and `halfWidth(s)` how wide it is. The way travelled is `yaw`, 0 toward `-z` and positive to the right.

## States

`title` → `ride` → `arrived` → `lift` → `ride`. `R` goes from `ride` back to `title`. The ways that teleport (to the lift, between its shots, back to the top) go through `Curtain`, which changes the place only while the picture is fully white. `advance(dt)` in `main.js` is one step of the world and `render()` draws it. The physics runs in fixed steps of 1/120 s.

The light follows the place and not the clock: `lightAt(s, eyeHeight)` interpolates six settings between the peak and the harbour.

## Camera

Every view is a goal of eight numbers about the rider: angle, distance, height, the point looked at, lens and roll. `Camera.update()` notices a change of view by its name, keeps the difference and its speed, and lets it die away. A new view therefore needs no transition of its own. Do not move the eye anywhere else; the hand-held shake in `main.js` is added last and is the only exception.

In a jump the view stays below: `Chase` follows only part of the height, so the rider rises in the picture. In deep snow it goes round to the side.

## The course

`FINISH` is 1510 m down. `slope`, `halfWidth`, the walls and `forest` in `mountain.js` are tables over `s`. `KICKERS` are the ramps, each with a gate of two poles at its lip, and `rampAhead()` finds the next one for the hint. `DRIFTS` are two terraces of deep snow, where `Ride` slows the board to a glide of 9 to 12 m/s.

All places are written as metres from the peak, not from the end. When the length changes, move them together: the tables, the rows of houses, church, fir, lanterns, `LIFT` and the lake in `mountain.js`, the poles and flags in `render.js`, and the penguin, the gull, the smoke and `SHOTS` in `main.js`.

## Poses

`moment()` turns what the ride is doing into shares of the poses in `POSES`, and the shares always make one whole. `Rider.pose()` mixes the rows, lets every number follow on a spring, and solves arms and legs to reach them. `Ride` tells it how quickly the board leaves the snow (`rise`) and in how many seconds it is back (`landIn`), which is what makes a jump go from pushing off through drawing the knees up to reaching for the snow.

After half a turn the tail goes first. `turned` then swaps the hands and turns the face, so the rider looks down the run either way.

## One text at a time

`#word` above and `#line` below are never shown together: `oneText()` in `main.js` shows her words in every frame only while there is no other text, whoever put it there. While the storyteller speaks, `teach()` is silent and a trick is not named; while a trick is named or a question is asked, `Narrator.update()` gets `busy` and waits. A lesson gives way to the storyteller. Each lesson has a few seconds in a visit, counted in `shown`. `main.test.js` rides twice and counts.

A new text goes into `words.js` in all four languages; the tests compare keys, variants and lengths. `index.html` holds only the names of the texts, and the first one, which has to be there before any module is.

## The storyteller

`LINES` in `narrator.js` holds every line with its moment and its length; the words are in `words.js`. `Narrator` picks the first line whose moment is now, says it once in a ride, and is quiet for at least three seconds after it. Nothing is queued. `sound.js` fetches the recordings after the ride has begun, unpacks one at a time and lowers the wind and the music while she speaks. Without sound or connection the words still show.

## A hold on the board

`Ride` decides whether a hold counts and `Rider.pose()` draws it. The knees pull the board up to the rider, the board tilts by the numbers in `GRABS`, and the arm is solved to reach the place `at`. After changing those numbers run `test/tricks.test.js`, which measures the gap between hand and board.

## Phones

`LEVELS` in `quality.js` sets dots, samples, shadow size and terrain for four levels. A phone starts at the second. Three things lower it:

- `Pace` takes dots away while frames are slow, unless the screen itself runs at a steady thirty.
- A lost WebGL context is built again in place, one level lower, and the ride goes on. The page is never loaded again by itself. Four losses in two minutes end with a message; losses while the page is out of sight do not count.
- `Guard` notes in `localStorage` that the page is in front. When the next page finds that note, the last one was ended by the browser, and it starts one level lower. The level is forgotten after a week. If the last level failed too, the page waits for a tap before it tries again.

`Renderer.rest()` gives the frame's pictures back when the page goes to the background.

## One frame

1. Sort trees into near, far and unseen, and hang the chairs on the rope.
2. Two shadow maps: 11 m around the rider and 95 m ahead of the camera.
3. The mountain's own shadow over the whole map, only when the sun has moved.
4. Tracks, drawn from above into a 52 m square that follows the camera.
5. The sky and the volumetric cloud, at half size.
6. The scene with multisampling: rider, things, terrain in nested grids, the ring of far mountains, then the sky behind it, cables, powder and snowfall.
7. Resolve, bloom, rays, tone curve.

Terrain vertices and `Mountain.height()` read the same grid through the same cubic B-spline, so the board rides exactly on what is drawn.
