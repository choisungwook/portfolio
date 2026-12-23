# akbun-bikenyc

A bike ride through Manhattan in the browser. The streets, buildings, trees, cars, people, sky and sound are made by code while the page loads. It has no dependencies, no build step and no model, image, audio or map files.

## What it does

| Feature | How it works |
|---|---|
| Ride | Pedal, steer, brake, stand, hop, skid, wheelie and ride no-handed, from the handlebars, from behind or from above |
| City | About 2,600 blocks and 94,000 buildings on the real avenues and streets, 25 landmarks, the parks, and bridges you can ride |
| Street life | Cars that keep to lanes, one-way streets and lights; people who walk round their block; racks where you can change bikes |
| City map | The camera rises over the rider until the whole city is in view, and comes down the same way. Pick a place or click anywhere to ride there |
| Street furniture | Steam from manholes and stacks, sidewalk sheds, food carts, subway entrances, garbage bags, parking meters, roadworks with barrels and barriers, bins, cones, bollards, railings with shrubs, overhead wires, litter and fallen leaves, closed shutters, tags and painted-over walls, flags, parking and one-way signs |
| Finds | 30 places to pass and things to do, remembered in the browser |
| Look | A low, warm October sun, cool shade, cracked and patched asphalt, light thrown back by windows, haze towards the sun, motion blur and film grain |
| Sound | Cars humming past on the side they are on, a low city murmur, tyres, wind, freewheel, bell and horns |
| Time of day | Any hour; it starts just after three in the afternoon. The sun follows a mid October day; windows, lamps and headlights come on after dark |
| Design system | Rules, colours, materials and 37 parts in files that people and AI can read. The page runs on the same files, and a test keeps them true |
| Photo | Stops the ride, turns the camera round the rider and saves a PNG |

## Quick start

Start a static server for the page:

```bash
cd product/akbun-bikenyc/workspace && npm start
```

Then open port 4391 on localhost. It needs a browser with WebGL 2 that can import JSON modules, which most browsers can since 2025. `/design.html` on the same port shows the design system.

## Deployment

Cloudflare serves `workspace/src` as static files, with no build and no server code. The steps for setting that up, including the build watch paths that keep other products from triggering it, are in [wiki/development.md](./wiki/development.md).

## Load on the graphics card

A street view is up to about 3.6 million triangles before hidden buildings are skipped. The page sends a frame only after the last one is finished. When frames stay slow it lowers the resolution, then the picture quality, and stops the ride when even the lowest is too slow. On an M3 Pro at 1280 by 720, street views ran at 60 frames a second at all three quality levels, and at 1920 by 1080 at Standard.

## Directory layout

| Directory | Description |
|---|---|
| `workspace/src/` | The page: HTML, CSS and plain ES modules |
| `workspace/src/design/` | The design system. Start with [DESIGN.md](workspace/src/design/DESIGN.md) |
| `workspace/test/` | Tests that run on Node with no browser and no GPU |
| `wiki/` | Project notes to read before changing anything |
| `knowledge/` | Decisions and their reasons |
