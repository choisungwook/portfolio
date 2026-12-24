# Rights

What the page is made of and where it comes from, for commercial use. This is a record of sources and not legal advice.

| Part | Source | Licence needed |
|---|---|---|
| Fonts | None are sent. The page asks for `ui-rounded, system-ui, sans-serif`, which the visitor's device already has | None |
| Name and logo | Drawn as SVG lines in `js/ui.js`, not set in a font | None |
| Picture for shared links | `share.jpg`, a frame of the game with the logo | None |
| Icons | Drawn in `js/ui.js` and `icon.svg` | None |
| Character, suit, goggles, board | Shapes and colours in `js/rider.js` and `js/meshes.js`, made for this game. The hood takes the plump bean shape and the dot eyes of akbun's whale mascot | None |
| Poses | Numbers in `js/poses.js`, no motion capture | None |
| Mountain, trees, houses, textures | Computed in `js/mountain.js` and `js/meshes.js` | None |
| Penguin and gull | Shapes in `js/rider.js` | None |
| Light, sky, cloud and tone curve | Formulas in `js/shaders.js` and `js/light.js`. The tone curve is our own, with five numbers fitted to the look we wanted | None |
| Music and sounds | Computed in `js/sound.js`, no recording or sample | None |
| Voice | `voice/*.mp3`, made with Qwen3-TTS 1.7B VoiceDesign (Apache 2.0) from a description in words. No recording of a person was given to it and none is imitated. The words are our own | None for the recordings; the model itself is not sent |
| Code | Written for this product, under the MIT licence of this repository | None |
| Libraries | None | None |

Common formulas are used in the code: gradient noise, surface nets, the mulberry32 random numbers, the sRGB curve and the turning of a vector by a quaternion. They are methods and not somebody's text.

Names of grabs, such as indy and method, are the usual words of the sport. No brand is shown on the suit or the board.

## Keeping it so

`test/own.test.js` fails when a font, a picture, a sound file that is not a line of the script, a library or an outside address gets into `workspace/src`. Whoever wants one writes its source and licence into the table above first.

## Not settled here

- The MIT licence lets others use this code commercially too, with the shapes of the character in it. A separate licence for the character would have to be chosen by the owner.
- The name "Downwhale" has been looked up on the web only. A search in the trade mark registers of the countries concerned is still to be done before selling anything under it.
