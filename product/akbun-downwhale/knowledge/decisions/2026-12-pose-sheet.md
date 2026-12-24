---
type: Decision
title: The rider moves by a sheet of poses in numbers
description: Ten rows are mixed by what the ride is doing, with no recorded motion and nothing to download.
tags: [character, animation, mobile]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T07:40:00Z }
---

## 결정

`workspace/src/js/poses.js` holds ten poses of 15 numbers each. `moment()` gives every pose a share, the mix follows on springs, and the limbs are solved to reach it. Hands have a bone of their own, and are half closed mittens with a white cuff.

## 이유

- A sheet of drawn frames would have to be downloaded and kept in memory, and shows one side only, while the camera walks all round. The numbers are 2 KB compressed. A pose takes about 6 µs instead of 5 µs in node on a Mac.
- Before, the stance was a formula in crouch, speed and lean. Correcting one moment changed the others, and the face stayed near the toes instead of looking down the run.
- A jump needs four stances in a second. They are chosen by the speed away from the snow and the seconds until landing, not by the time in the air, because a hop and a ramp differ by a second.
- A rider who lands half a turn goes tail first. Hands, face and the side of the lean all have to change ends, or the rider looks uphill and leans out of the turn.

Hands say more than any other part. With open fingers, a bent elbow and the palm toward the viewer a rider seems to give a blessing. So the arms are long and low, the back of the hand is turned up or away from the body, the fingers are closed, and nothing is held up to the face. `poses.test.js` measures the elbow, the forearm and the palm in every pose.

The arms are held apart toward the toes and the heels in the air. Along the board they would hide behind the body, because the camera is behind.
