# Design System

How the ride looks, written down so that anyone, person or AI, can add to it and get the same picture.

## The look in one paragraph

A person rides a city bike down a Manhattan street in October, a little after three. The sun is low and warm behind thin haze, and half of the street lies in cool shade. Everything has been used: the asphalt is cracked and patched, cars are dusty, walls have flaked, leaves lie in the gutter. Colours are dull, with a few strong ones on signs, cones and awnings. The picture is a little faded and grainy, like film, and the rider's own hands are always at its lower edge.

## Files

| File | Holds | Read it when |
|---|---|---|
| `tokens.json` | Every value: light, lens, finish, materials, colours, wall styles, limits | You need a number or a colour. The page runs on this file |
| `rules.jsonl` | One rule per line, with its reason, how it is checked, its tokens and its code | Before making or changing anything. Filter by `area` |
| `parts.jsonl` | One part per line: size, materials, triangles, what must be true of it, how it is worn | You make a new part or change one |
| `pictures.jsonl` | Brightness and colour of the first picture at every starting place | You check that the look has not moved |
| `../js/parts.js` | The builder of each part, by the same name | You want an example to copy |
| `../js/check.js` | The checker | You want to know what a machine can see |

`design.html`, served next to the ride, shows every part under the real light with its measurements, and all colours, materials and rules.

## Order of importance

When two rules pull apart, the earlier one wins.

1. **Limits.** The triangle limit and sixty frames a second.
2. **Light.** Low sun, readable shade, contact with the ground.
3. **Wear.** Nothing is clean.
4. **Real size.** Metres, not taste.
5. **Difference.** No two alike, always from a seed.
6. **Detail.** Painted first, modelled only when the outline changes.

## Make a new part

1. Look whether it exists. Search `parts.jsonl` and `detail.js` for the thing. If it does, improve its builder.
2. Read the rules of the areas `shape`, `surface` and `colour`, and the line of the part in `parts.jsonl` that is most like yours.
3. Find the real size in metres and write it down before you build.
4. Write the builder in `detail.js` for street furniture or `models.js` for things that move. Use `Builder` from `mesh.js`: `color(hex, material)`, then `box`, `lathe`, `tube`, `sphere` or `quad`.
5. Give each surface a material by what it is, not by how you want it to look. In `tokens.json`, `paints` says what the shader already adds to it. Do not draw that again. `PAINT` and `METAL` add nothing, so seams on those are thin dark quads.
6. Take the colour from `tokens.json`; add a missing one under `street` with a plain name. Older builders still hold a few colours of their own. Do not copy that.
7. Break the symmetry once: a dent, a turn, a missing piece, something left on top.
8. Export the builder at the end of `detail.js`, add it to `parts.js`, and add a line to `parts.jsonl`. `size` is width, height and length as the test measures them, for seed 7. `maxTriangles` is about a tenth more than the largest of a few seeds. Set `hangs` if it does not stand on the ground and `accent` if it is meant to catch the eye.
9. Place it, as described below.
10. Run the tests. Then look at it in `design.html?part=<id>` from the front, the side and the shade, and in the street with the picture check.

### Place it

`buildBlock` in `detail.js` fills one block. It has three builders, and the choice decides which shadows a thing throws:

| Builder | For | Shadow |
|---|---|---|
| `b` | Bodies | Always |
| `bars` | Thin things: rails, handles, wires | Only close to the eye |
| `fine` | Litter, trim, leaves | None |

- Every triangle in `b` counts again for each shadow map it is drawn into.
- `F` is one side of the block. `F.at(s, o, y)` is the point `s` metres along it, `o` metres out and `y` up. Out is towards the road, so `o` is negative on the pavement. `KERB` is the height of the pavement.
- `F.nx, F.nz` points to the road. The front of a part is -z when it is built alone. Turn it to the road or to the walkers on purpose.
- From the kerb inwards, things with a fixed place stand at `o` between -0.4 and -0.6: lamps, signs, meters, bollards. Bins, boxes and news boxes stand near -0.75 to -1. Corners belong to the traffic lights.
- `r` is the seeded generator of the block. One more call moves everything that is built after it. Place new things after the fallen leaves at the end of `buildBlock`, or give them a generator of their own: `rng(hash2(x, z))`.

### Know what is left

The fullest view uses more than 99 percent of `budget.streetTriangles`. Print what each place uses:

```bash
cd product/akbun-bikenyc/workspace && SHOW=1 node --test test/budget.test.mjs
```

If a new part does not fit, make it rarer, make it simpler, or take triangles from something nobody looks at.

## Change the look

1. Change the token, not the code. If the value is not a token yet, make it one.
2. Run the tests, then the picture check below.
3. If the change is meant, replace `pictures.jsonl` with the lines that the check returns, and say in the commit what moved and why.

## Check

Run the rules that a machine can check:

```bash
cd product/akbun-bikenyc/workspace && npm test
```

Compare the picture of every starting place with the record. Open the ride with `?still&q=Standard` in a window of 1280 by 720, then run this in the console:

```js
const { wrong, lines } = await app.audit(); console.log(wrong, lines);
```

An empty `wrong` means the same look. The record was made on one graphics card. Another may differ by a little everywhere; then record it there first, make your change, and compare with that.

## Judge by eye

A machine cannot see whether a street feels real. For rules with `check: eye`, compare the old and the new picture of the same place side by side, and ask someone who does not know which is which:

1. Which one looks more like a photograph taken from a bike?
2. What gave the other one away? Name the surface and the place.
3. Is anything in the better one worse than before?

Keep a change only when two people, or two fresh AI agents, choose it without knowing. A difference of one or two points in a score is noise.

## Known weak points

- People. Faces, hands and cloth do not hold up closer than about three metres.
- Car bodies. Curves are simple, and lamps lie flat on the body.
- Shop windows. The goods repeat as a grid.
- Tree crowns. Leaves are flat cards with hard edges.

Do not hide these with blur or darkness. Keep them at a distance, or improve the part.
