# Feature map

What a user can see and act on, by the name this wiki uses for it. Selectors are from `workspace/src/index.html`.

| Name | Selector | What it does |
|---|---|---|
| View | `#view` | The picture. A key, click or tap starts. Dragging turns; on the Moon the first finger is a stick, and a second one pushes |
| Waiting screen | `#wait` | Progress while the page is made, and the reason when it cannot be drawn. After 8 seconds without the modules it says that the connection is slow; when a module is missing it asks for a reload |
| Title | `#title` | The name, one sentence, and how to begin |
| Hint | `#line` | One sentence at a time, chosen in `guide.js`. Mostly empty |
| Narration | `#line.voice`, `src/voice/` | Eleven spoken lines, each once in a journey, at the moments in `narrator.js`. The words take the place of the hint while they are spoken, except for the hints needed at once. The sound button silences the voice, and the words stay |
| Pointer | `#way`, `#halo` | Leads to the Moon in space and to the ring on the ground, in a yellow green that nothing else has. A circle and the distance while the goal is in view, a large arrow at the edge while it is not |
| Law | `#law` | g = GM/r² with the numbers of this moment and a curve. Writes itself in the first seconds, stays while you fly, and makes room once you run on the Moon |
| Shells | `#shells` | The numbers beside the circles of equal pull around the Moon |
| Push button | `#push` | Touch only. The same as `space` |
| Flag button | `#flag` | Touch only. Shows when the flag can be planted or taken back. In the middle of a bound it is planted after the landing |
| Sound button | `#sound` | Sound on and off |
| Language | `#lang`, `#langs` | Korean at first. Korean, English, Japanese or Chinese; the choice is kept for the next visit |
| How to play | `#how-open`, `#how` | The keys, or the touches on a phone, and what this is |

## Places

| Name | Where | What it does |
|---|---|---|
| Site | Around `u`, `v` = 0 | Where the fall ends |
| Ring | `RING` in `ground.js` | Sixteen lamps under a column of light. Slows a runner, and lets go of you after a full crouch |
| The four worlds | `WORLDS` in `sky.js` | Ringed, blue, rust and pale. They grow a little when flown at and shrink again. None can be reached |
