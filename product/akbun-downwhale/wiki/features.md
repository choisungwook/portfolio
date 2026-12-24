# Feature map

What a user can see and act on, by the name this wiki uses for it. Selectors are from `workspace/src/index.html`.

| Name | Selector | What it does |
|---|---|---|
| View | `#view` | The picture. Click or tap starts, goes up again or skips the lift. The first finger steers, a tap or a flick up jumps, a finger held in the air grabs the board |
| Waiting screen | `#wait` | Progress while the mountain is made or the picture is made again, and the reason when it cannot be drawn |
| Title | `#title` | The name and the two ways to start. Any key starts too |
| Start button | `#start` | Starts with keys or touch |
| Camera button | `#by-body` | Asks for the camera and starts when you stand in view |
| Sound button | `#sound` | Music off, all sound off, everything on |
| Help | `#help-open`, `#help` | All keys, touch and camera moves |
| Word | `#word` | Short lessons, the name of a trick or the seconds in the air, and questions. A jump is asked for before every ramp and in deep snow, unless one was made in the last nine seconds |
| Line | `#line` | What the storyteller says, in Korean when the browser is Korean and else in English |
| Place | `#place` | The name of the place just reached |
| Map | `#map` | During a ride and at the harbour, in the top right corner: the run from above with ramps and deep snow, the line ridden so far, the metres down and the per cent left |
| Mirror | `#mirror` | Your outline while the camera is on, and what it waits for |
| Camera off | `#camera-off` | Turns the camera off; the ride goes on with keys or touch |

## Jumps

Seven ramps, each between two tall orange poles. A jump works anywhere on the snow and goes further from a ramp.

## Tricks

Indy, melon, method, nose grab and tail grab, alone or with a spin of 180 degrees and more. A clean one shows its name and the whale blows a fountain. The best of the ride is named at the harbour.

## Places

Blowhole Peak, Sharkfin Edge, The Narrows, Whitecap Field, Halfway Buoy, Kelpwood, Harbour Lights. They are in `PLACES` in `workspace/src/js/mountain.js`. The Narrows and Halfway Buoy end and begin with deep snow, where the board slows to a glide and the view goes round to the side. A penguin slides along through Whitecap Field and a gull crosses where Kelpwood begins.
