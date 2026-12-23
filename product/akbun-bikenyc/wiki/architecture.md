# Architecture

Plain ES modules in `workspace/src/js`, loaded by one page. Nothing runs on a server.

## Modules

| Module | Role |
|---|---|
| `city.js` | Data written by hand: shoreline, roads, neighbourhoods, landmarks, parks, bridges, starting places |
| `plan.js` | Turns that into a street network, blocks, lots, buildings and trees. Also street names at a point and traffic lights |
| `world.js` | Meshes for the whole city: walls, ground, road paint, bridges, landmarks, far shores |
| `facade.js` | Window and floor layout, shared by the wall shader and the geometry added near the eye |
| `detail.js` | Stoops, railings, fire escapes, awnings, lamps, lights, parked cars, racks and street furniture for the nearest blocks |
| `models.js`, `mesh.js` | Trees, cars, people, the bike and the hands, and the builder they use |
| `traffic.js` | Moving cars and pedestrians |
| `ride.js` | Bike physics and collisions. Knows nothing about drawing |
| `view.js` | Poses the bike and rider, and works out the camera |
| `render.js`, `shaders.js`, `textures.js`, `gl.js` | WebGL 2 |
| `scene.js` | Uploads the city and picks trees by distance |
| `sound.js` | Web Audio synthesis |
| `finds.js`, `ui.js` | Finds and everything drawn over the street |
| `pace.js` | Decides when to lower the resolution, the quality, or stop. Knows nothing about drawing |
| `../design/tokens.json` | Colours, light, lens, finish, materials and limits. The modules above import it, so change values there |
| `parts.js`, `check.js`, `design.js` | Every part by name, the checker of the design rules, and the page `design.html` |
| `main.js` | Start-up, input, the frame loop, saving |

`city.js`, `plan.js`, `geo.js`, `ride.js` and `finds.js` touch neither the DOM nor WebGL. In `world.js` only `uploadWalls` uses WebGL.

## Coordinates

- Metres. x grows east across town with Fifth Avenue at 0. z grows downtown with Houston Street at 0, so street n is at z = -81 n. y is up.
- Hand-written lists in `city.js` count uptown as positive. `ROADS` and `buildNetwork` flip the sign. Anything else that reads the lists must flip it too.
- A heading of 0 is uptown and grows clockwise. `NORTH` is the heading of true north.
- Polygons have positive area in x, z. Each corner carries a tag for the edge that follows: a road id, or -1 party wall, -2 rounded corner, -3 free-standing front.

## Making the city

1. `buildNetwork` joins roads where they cross and clips them to the shore.
2. Blocks are the faces between roads, pulled in by the road width.
3. Blocks are cut into lots, and each lot gets a height and style from its neighbourhood.
4. `buildWalls` writes the walls in chunks, which are culled by their boxes. About fifty thousand walls at a time go to the card as one part, from memory that the next part uses again.

Random choices use a seeded generator, so the city is the same on every visit.

## Starting up

`start` in `main.js` hands every shader to the driver first, builds the city and models while the driver compiles, and makes the renderer last. The short flight down to the street follows; any key or click hands over the controls at once, while the camera is still coming down. `window.app.log` holds the milliseconds of each step.

`sculpt` in `mesh.js` skips blocks of space that hold no surface and leaves distant parts out of the rest. It gives the same mesh as sampling every point.

## Drawing a frame

1. Three shadow maps. The nearest is redrawn every frame, the others less often.
2. The lit scene into a multisampled half-float target. Windows, brick, shop fronts and room interiors are worked out in the wall shader.
3. Sky, water and leaves.
4. Occlusion at half size, bloom, exposure from the average brightness, motion blur, tone mapping, grain. The blur compares the depth with the camera of the frame before, and leaves the bike and hands sharp.

### Detail that is painted, not modelled

- Cars. The body carries the place of its wheels in the vertex colour and of its doors in the UV; `SOLID_FS` cuts the arches, draws the seams and paints lamps, bumpers, air intake, grille, plate and spokes. The radius of the wheels tells the shader which kind of car it is. The far model of a car has none of this.
- People. Clothes, hair and face are chosen per pixel from the height on the body (`worn`, `people`, `face`). Arms are a surface apart from the coat, because `limb` bends them at the elbow in the vertex shader. The seed of a person decides where they look, which leg they stand on and whether they hold a phone; the phone is in every mesh and shrinks to a point when unused.
- The soft dark patch under cars and people is a quad with material `SHADE`, the only see-through thing in the solid pass. It casts no shadow.
- Roads. Each street has one ribbon of `ASPHALT` whose UV runs across and along it, so the shader knows where wheels polish the lane, where oil drips and where the gutter is. Crossings have no ribbon and get cracks and repairs only.
- Sun in the shade. `thrown` in `shaders.js` lays soft panes of light on shaded ground, as windows across the street would. It is placed by noise, not traced.
- Cracks, patches, manholes, worn paint, rain pipes and stains come from world position, so no two streets repeat.
- Shadow edges are seven samples turned differently at each pixel.

### Cameras

- `camera` in `view.js` gives the three riding views and the photo view. `camera` in `main.js` picks one, and `S.move` blends two of them while the bike moves on.
- `S.up` runs from 0 in the street to 1 over the map. `flight` in `view.js` turns it into a camera. The distance to the rider grows by the same factor each moment, so the flight never seems to stop or rush. The camera looks almost straight down until it is above the roofs, then turns north and leans back. `S.up` can turn round at any moment, so M works in mid-flight.
- `first` in `main.js` hides the rider when the eye is inside the head, whatever the view.
- From above, the camera stands steeper when a building is in the way, and `uRider` opens a gap in the trees between the eye and the rider. Their shadows stay.

### What is left out

- Hidden buildings. `ask` in `render.js` draws the box of each chunk as an occlusion query, and `behind` skips a chunk whose last answer was no. Answers come a frame or two late, so anything new to the view, within 25 m, or after a jump counts as seen. Above 60 m nothing is skipped. With `still` the answers never arrive, so everything is drawn.
- Far cars and people use simple models. Those near the eye still cast the shadow of the simple one.
- Fallen leaves on the ground are mostly painted (`leaves`), so that they cost no triangles. Tags, shutters and flaking coats of paint are part of the wall shader.
- Shadows. A block's mesh is ordered large parts, thin bars, trim. `casts` holds how much of it each shadow map draws: bars only in the nearest, trim in none.

Positions are sent relative to the eye, because 32-bit floats jitter at the far end of a 20 km island.

## The frame loop

`loop` in `main.js` places a fence after each frame and starts the next one only when it has passed. `pace.js` measures the display and keeps each frame on screen for the same number of refreshes, about 60 frames a second: one refresh at 60 Hz, two at 120 Hz.

`push` judges 120 frames at a time. When more than a tenth are late, the resolution drops in steps of 12% to about 60%, and comes back after half a minute without late frames. If a lower resolution does not help, as on a 30 Hz display, it is given back. Above 38 ms the quality steps down from High to Standard to Low for this visit; the saved setting stays. Five frames in a row over 700 ms at Low stop the ride. A page without focus is not judged. During the flight only the frames over 700 ms count. `QUALITY` in `render.js` also caps the number of pixels: about full HD in Standard, half of that in Low and twice in High.

`buildBlock` in `detail.js` is a generator. `update` runs it for 2.5 ms a frame, because a whole block takes up to 30 ms and would stop the ride for a moment.

## Storage

`localStorage` key `bikenyc` holds finds, neighbourhoods, racks, distance and settings. The page works without it.
