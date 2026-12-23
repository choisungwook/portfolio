// Hands that know the way: to the Moon, to the flag, along the ground in time, into the ring, and off.
import { Camera } from '../src/js/camera.js';
import { Ground, RING } from '../src/js/ground.js';
import { Journey, hands } from '../src/js/journey.js';
import { cross, dot, len, scale, vec } from '../src/js/math.js';

export const ground = new Ground();

export function pilot(j, hand, { beat = true, leave = true } = {}) {
  hand.turn = hand.tip = hand.push = hand.run = hand.brake = 0;
  hand.jump = false;
  if (j.mode === 'drift') {
    const to = scale(vec(), j.pos, -1 / len(j.pos)), right = cross(vec(), j.fwd, j.up);
    hand.turn = Math.max(-1, Math.min(1, dot(right, to) * 3));
    hand.tip = Math.max(-1, Math.min(1, dot(j.up, to) * 3));
    hand.push = 1;
  }
  if (j.mode === 'moon') {
    if (j.since > 2 && !j.flag.planted) hand.plant = true;
    if (j.since < 3) return;
    const du = RING.u - j.u, dv = RING.v - j.v, far = Math.hypot(du, dv);
    hand.turn = Math.max(-1, Math.min(1, ((j.head[0] * dv - j.head[2] * du) / far) * 3));
    if (far > 4) hand.run = 1;
    else if (leave) hand.jump = j.charge < 1;
    if (beat && far > 30 && j.air && j.mark.t < 0.2) hand.jump = true;
  }
}

/** Plays at 60 frames a second and calls each(frame, camera) after every one. */
export function play(seconds, { j = new Journey(ground), each = () => {}, how = pilot, busy = () => true, dt = 1 / 60 } = {}) {
  const cam = new Camera(j), hand = hands();
  cam.title = false;
  let left = 0;
  for (let t = 0; t < seconds; t += dt) {
    how(j, hand);
    for (left += dt; left >= 1 / 120; left -= 1 / 120) j.step(hand);
    cam.update(dt, busy(t));
    if (each(t, cam, j) === false) break;
  }
  return j;
}
