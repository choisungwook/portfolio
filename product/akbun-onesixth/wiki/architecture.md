# Architecture

One page, plain ES modules, WebGL2 and Web Audio used directly.

## Modules

| File | Job | Needs a browser |
|---|---|---|
| `js/journey.js` | The traveller: drifting, falling, running, leaving. All physics | no |
| `js/ground.js` | Heights of the Moon around the site, stones, sunlight, and the maps for the card | no |
| `js/camera.js` | Where the picture is taken from; every wish is eased | no |
| `js/guide.js` | Which hint helps now, and how much of the gravity lesson shows | no |
| `js/narrator.js` | Which line of the narration is spoken when | no |
| `js/poses.js` | The pose sheet: how the body is held at each moment, as numbers, and which poses a moment asks for | no |
| `js/suit.js` | The suit's mesh, bones and poses, and the swing of the flag | no |
| `js/sky.js`, `js/dust.js` | The four worlds that cannot be reached; dust, motes and footprints | no |
| `js/shapes.js` | Meshes made from numbers | no |
| `js/shaders.js` | All GLSL. `PLACE` colours the Moon for the globe and for the ground alike | no |
| `js/gl.js`, `js/render.js`, `js/flag.js` | WebGL helpers, the passes of one frame, the cloth of the flag | yes |
| `js/hud.js`, `js/words.js` | Pointer, formula and hints as HTML; the words in four languages | only `hud.js` |
| `js/fingers.js`, `js/pace.js` | Touch, and the size of the picture | no |
| `js/sound.js`, `js/main.js` | Breath and boots; the loop, keys and buttons | yes |

## Loading

`index.html` holds all of the style, the waiting screen with its words, and a short script that changes the words after 8 seconds or when a module is missing. None of it needs another file. Every module is listed as `modulepreload`, so that the browser asks for all of them at once. Once `main.js` runs, it takes over the words and shows how far the picture is.

## Scale

The centre of the Moon is the origin and one unit is a metre. Our Moon has a radius of 1800 m, 965 times smaller than the real one, with the real 1.62 m/s² on its ground. `REAL` turns lengths back, so that the numbers beside the formula are real kilometres and real accelerations: g = GM/r² gives the same g in both.

The landing site lies toward +Y. `u` and `v` are metres along the ground from there (`toPlane`, `toSphere`). Relief exists within 1280 m of the site, and the globe beyond is smooth.

## States

`drift` → `fall` → `moon` → `launch` → `drift`. `Journey.step()` moves the world by 1/120 s.

- `drift`: no friction. Thrust also turns the way you fly toward where you look.
- `fall`: begins at 2.3 radii when moving inward. The suit brakes and leads to the site from any side.
- `moon`: ballistic between strides. A push within 0.3 s before touchdown, or while the boots are down, counts as in time and raises `flow`, which sets speed and height.
- `launch`: from the ring, after a full crouch. 112 m/s, where 76 is enough to escape.

## Motion

`POSES` holds rows of 18 numbers: the trunk, both hands from the shoulders, both feet from the hips. `moment()` mixes the rows for what the journey is doing, and says how quickly to get there. On the way down they go from `fall` through `glide` to `brace`, and `absorb` takes the blow. `Suit.pose()` eases toward the mix, the trunk first and the limbs after it where nothing is stood on, and solves knees and elbows.

The flag's staff has a frame of its own (`Suit.carry()`): on the back, in the hands, or on the way between. The hands are drawn to two grips on it. `Journey.work` counts the seconds: struck at `STRIKE`, let go at `LET_GO`. Work begins only when the boots are down and the body stands, and the hands' other wishes wait, so that the staff in the hands and the one in the ground stand in the same place at the strike, when the renderer changes from one to the other.

A push shows in four ways: the traveller moves off ahead of the camera, the angle opens, gas leaves the pack (`Dust.jet()`), and the motes are drawn out into streaks (`Dust.trail`).

## Narration

`Narrator` speaks each of `LINES` once in a journey, when its moment is there and the last line is at least 4 seconds over. A moment that has passed is let go; the flag and the run may come in either order. `Sound.learn()` fetches the recordings one after another once the title shows, so that they never hold back the start, and keeps them packed. It asks again for what is missing when the page comes back into view or the journey starts again. `Sound.speak()` unpacks one line at a time and lowers the breath and the push meanwhile. Without the recordings the words still show.

## Sound that comes back

Safari on an iPhone may leave the sound of a page dead after a visit to another app, while its state says `running`. On a phone `Sound.back()` therefore stops and starts it, tries once more after a quarter of a second and once more at the next touch; a computer only starts it. If its clock stands after a second, `Sound.touch()` closes it and opens a new one. Switching the sound on again after a return opens a new one, because silence with a running clock cannot be seen from the page.

## One frame

1. The shadow of the traveller and the flag, 1024 by 1024. Shadows of craters and stones are worked out once, because the Sun does not move.
2. Sky, stars, the disc of the Sun and the four worlds, without depth.
3. The Moon: a globe from afar, or nested grids around the camera below 2400 m. Relief grows from nothing on the way down, so the change does not show.
4. Stones, lamps, suit, flag.
5. Additive lines and light: footprints, landing mark, column of light, shells of equal pull, dust, glare.

Everything is drawn straight to the screen. Nothing is kept aside for blur or glow.
