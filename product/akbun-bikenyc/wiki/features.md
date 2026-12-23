# Feature map

What a user can see and act on, by the name this wiki uses for it. Selectors are from `workspace/src/index.html`; `ui.js` fills them in.

| Name | Selector | What it does |
|---|---|---|
| Street view | `#view` | The canvas. Drag to look round |
| Loading note | `#loading` | Shown while the city is built, and when the ride cannot go on |
| Where | `#where` | Small map, street, nearest cross street, neighbourhood |
| Small map | `#mini` | Turns with the bike. Blue dots are racks, yellow dots are finds not made yet |
| Speed | `#speed` | Miles an hour |
| Key hints | `#keys` | First steps, and E beside a rack |
| Neighbourhood title | `#title` | Fades in when you cross a boundary |
| Voices | `#say` | What a pedestrian calls out |
| Note | `#toast` | A find, a saved photo, a change of quality |
| View button | `#look` | Shows the present view, and changes it as V does |
| Menu button | `#more` | Opens the pause menu |
| Touch buttons | `#touch` | Steer, brake and pedal on touch screens |
| City map | `#map` | Labels in `#pins`, and `#back` to return |
| Photo bar | `#photo` | `#save` and `#on` |
| Pause menu | `#menu` | Ride on, City map, Photo, Finds, Settings, Controls, Credits |

## Keys

| Key | Action |
|---|---|
| W, S, A, D or arrows | Pedal, brake, steer |
| Shift | Stand on the pedals |
| Space, C, X, Z | Hop, skid, wheelie, no hands. X with S lifts the back wheel |
| E, B | Change bikes at a rack, bell |
| V, Q, R | Change view (handlebars, behind, above), glance back, back to the street |
| Mouse wheel | Closer or further away, in the view from above, on the map and in photos |
| M, P, Esc, H | City map, photo, pause, hide the overlay |
