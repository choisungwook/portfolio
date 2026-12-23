---
type: Decision
title: Make the street feel lived in with low sun and wear
description: Realism comes from light, wear and weight on the ground, painted in shaders within the same triangle limit.
tags: [graphics, look, performance]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T06:33:53Z }
---

# Make the street feel lived in with low sun and wear

## 결정

- The ride starts just after three in the afternoon. The sun is low and warm, shade is cooler, and haze glows towards the sun.
- Clean surfaces are treated as a fault. Roads, paint, walls, cars and kerbs all get wear, dirt or repairs.
- New detail goes into shaders first and into triangles only when the outline changes.
- Shaded streets get patches of light as if windows across the street threw the sun back. They are placed by noise.
- Some narrow streets have poles with overhead wires, though Manhattan keeps most of its wires underground.
- The street sound is quiet. A passing car is a smooth hum with a little tyre noise, and nothing idles when no car is near.

## 이유

- At full brightness and with clean materials the city read as a model. Colour alone did not fix that; what helped was the contact shade under cars, broken asphalt and dark glass.
- A street view is already at the triangle limit, so modelled wheels or cracks would cost the frame rate. Painted ones cost nothing measurable: 56 to 60 frames a second at 1920 by 1080 on an M3 Pro, as before.
- A narrow street lies in shade most of the day and then looks flat and grey. Moving the start to noon lit more road but lost the long shadows and the warm light, so the hour stayed and light was added to the shade.
- Wires close the empty sky above narrow streets and throw thin shadows on the road. That is worth more to the picture than being right about the cables.
- Passing cars made only of filtered noise sounded like waves on a beach. Uneven firing pulses sounded like a tractor, and an idling bed of them ran under the whole city. Smooth tones slightly out of tune do neither.
