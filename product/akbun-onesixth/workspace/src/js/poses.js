// The pose sheet: how the traveller holds the body at each moment, as numbers, and which poses a moment asks
// for. Look at all of them with testkit/sheet.html.
//
// trunk: height of the hips, lean of the whole body, bend at the waist, nod (minus is up), look (plus is left).
// Hands from the shoulders and feet from the hips: outward, up, ahead, in metres.

import { GRAB, LET_GO, STRIKE, TAKE, gravity } from './journey.js';
import { clamp, dot, len, smooth } from './math.js';

export const HIGH = 0, TILT = 1, FOLD = 2, NOD = 3, LOOK = 4, LX = 5, RX = 8, LF = 11, RF = 14, DOWN = 17, COUNT = 18;

const row = (trunk, left, right, leftFoot, rightFoot, down = 0) => new Float32Array([...trunk, ...left, ...right, ...leftFoot, ...rightFoot, down]);
export const POSES = {
  // Nothing pulls: the knees and elbows find their own middle, and the hands float wide apart.
  float: row([0.95, 0.16, 0.2, -0.14, 0.08], [0.31, -0.05, 0.27], [0.36, -0.25, 0.14], [0.1, -0.54, 0.26], [0.13, -0.62, 0.02]),
  // The pack pushes: head first, with arms and legs left behind.
  push: row([0.96, 0.72, -0.04, -0.62, 0], [0.24, -0.4, -0.2], [0.29, -0.33, -0.26], [0.04, -0.78, -0.1], [0.07, -0.66, -0.3]),
  // To the right. Arms and legs go the other way, because there is nothing to push against.
  turn: row([0.95, 0.12, 0.16, -0.05, -0.5], [0.06, 0.04, 0.44], [0.48, 0.1, -0.08], [0.2, -0.62, -0.16], [0.02, -0.64, 0.24]),
  slow: row([0.95, -0.22, 0.26, 0.05, 0], [0.33, 0.1, 0.36], [0.36, 0.04, 0.34], [0.12, -0.52, 0.42], [0.13, -0.58, 0.36]),
  reach: row([0.95, 0.24, 0.1, -0.2, 0.05], [0.38, -0.24, -0.06], [0.02, 0.2, 0.48], [0.07, -0.62, 0.08], [0.09, -0.68, -0.24]),
  // Down to the Moon. High up the arms trail low and wide, and one knee is drawn up: never both hands in the air,
  // which looks like giving in.
  fall: row([0.95, 0.14, 0.1, 0.3, 0.1], [0.4, -0.31, -0.08], [0.45, -0.18, 0.1], [0.03, -0.75, 0.04], [0.06, -0.55, -0.2]),
  // The pack brakes. The body rights itself, and the arms keep the balance, long and a little below the shoulders.
  glide: row([0.95, -0.06, 0.14, 0.4, 0], [0.48, -0.17, 0.08], [0.49, -0.1, 0.12], [0.05, -0.74, 0.14], [0.07, -0.64, -0.04]),
  // The boots look for the ground.
  brace: row([0.95, -0.04, 0.2, 0.5, 0], [0.39, -0.28, 0.18], [0.41, -0.23, 0.2], [0.07, -0.78, 0.18], [0.09, -0.75, -0.02]),
  // And find it. A sixth of the weight, but all of the speed: down deep, and slowly up again.
  absorb: row([0.55, 0.4, 0.42, -0.05, 0], [0.36, -0.33, 0.16], [0.31, -0.38, 0.2], [0.1, -0.8, 0.18], [0.12, -0.8, -0.16], 1),
  stand: row([0.92, 0.06, 0.06, -0.08, 0], [0.2, -0.42, 0.12], [0.22, -0.43, 0.06], [0.06, -0.8, 0.08], [0.07, -0.8, -0.06], 1),
  crouch: row([0.58, 0.42, 0.32, -0.42, 0], [0.24, -0.2, -0.42], [0.26, -0.18, -0.42], [0.07, -0.8, 0.07], [0.08, -0.8, -0.05], 1),
  // Off the left foot. The other bound is this one in a mirror.
  bound: row([0.95, 0.24, 0.12, -0.12, 0], [0.26, -0.16, -0.16], [0.24, -0.06, 0.36], [0.05, -0.5, 0.36], [0.04, -0.6, -0.42]),
  meet: row([0.93, 0.02, 0.16, 0.05, 0], [0.34, -0.14, 0.2], [0.36, -0.16, 0.14], [0.05, -0.75, 0.24], [0.05, -0.7, -0.1]),
  // The great leap: thrown open from the toes to the finger tips.
  leap: row([0.97, -0.08, -0.16, -0.5, 0], [0.3, 0.42, 0.06], [0.34, 0.38, -0.08], [0.04, -0.8, -0.05], [0.06, -0.72, -0.22]),
  rise: row([0.96, 0.02, -0.08, -0.22, 0.05], [0.5, 0.1, -0.08], [0.49, 0.0, 0.08], [0.09, -0.72, 0.1], [0.12, -0.58, -0.26]),
  // Turned toward what is left behind, one hand held out to it.
  part: row([0.95, 0.12, 0.08, 0.08, -0.08], [0.42, -0.18, -0.08], [0.2, 0.18, 0.42], [0.08, -0.68, 0.06], [0.12, -0.58, -0.22]),
  // The flag: a hand goes back for it, both lift it, and it comes down.
  grasp: row([0.92, -0.04, -0.06, 0.02, 0.45], [0.02, 0.3, -0.3], [0.26, -0.36, 0.12], [0.07, -0.8, 0.12], [0.09, -0.8, -0.14], 1),
  lift: row([0.97, -0.05, -0.1, -0.45, 0], [0, 0.5, 0.2], [0, 0.42, 0.25], [0.08, -0.8, 0.26], [0.1, -0.8, -0.26], 1),
  strike: row([0.68, 0.34, 0.5, 0.3, 0], [0, -0.3, 0.38], [0, -0.38, 0.36], [0.09, -0.8, 0.3], [0.11, -0.8, -0.3], 1),
};

const MIRROR = [0, 1, 2, 3, 4, 8, 9, 10, 5, 6, 7, 14, 15, 16, 11, 12, 13, 17];
/** Moves `want` toward a pose by a share of the way. */
const mix = (want, pose, share, mirror = false) => {
  if (share <= 0) return;
  for (let i = 0; i < COUNT; i++) {
    const x = mirror ? pose[MIRROR[i]] * (i === LOOK ? -1 : 1) : pose[i];
    want[i] += (x - want[i]) * share;
  }
};
/** What floats never holds quite still, and no two limbs move together. */
const sway = (want, t, much) => {
  for (let i = LX; i < DOWN; i++) want[i] += Math.sin(t * (0.31 + 0.047 * ((i * 5) % 7)) + i * 1.9) * much * (i < LF ? 1 : 0.7);
  want[LOOK] += 0.16 * Math.sin(t * 0.19) * much * 14;
  want[NOD] += 0.07 * Math.sin(t * 0.23 + 1) * much * 14;
};

/** Writes the pose that this moment asks for, and returns how quickly the body goes there. */
export function moment(want, j, t, reach) {
  const P = POSES;
  want.set(P.float);
  if (!j) return 1.5;
  if (j.mode === 'drift') {
    const turn = clamp(Math.abs(j.spin[0]) / 0.6) * (1 - 0.6 * j.thrust);
    mix(want, P.reach, reach);
    mix(want, P.slow, j.slowing ?? 0);
    mix(want, P.push, smooth(0, 1, j.thrust));
    mix(want, P.turn, turn, j.spin[0] > 0);
    sway(want, t, 0.07 - 0.045 * j.thrust);
    return 1.8 + 1.2 * j.thrust;
  }
  if (j.mode === 'fall') {
    mix(want, P.fall, smooth(0, 3, j.since));
    mix(want, P.glide, smooth(1100, 380, j.alt));
    mix(want, P.brace, smooth(48, 6, j.alt));
    sway(want, t * 1.4, 0.035 * smooth(15, 300, j.alt));
    return 1.8;
  }
  if (j.mode === 'launch') {
    const { since } = j;
    want.set(P.leap);
    mix(want, P.rise, smooth(1.4, 4, since));
    mix(want, P.part, smooth(5.5, 9, since));
    mix(want, P.float, smooth(13, 18, since));
    sway(want, t, 0.06 * smooth(1.5, 5, since));
    want[RX + 0] += 0.1 * Math.sin(since * 4.2) * smooth(7.5, 8.2, since) * smooth(12, 11, since); // goodbye
    return 9 - 7.2 * smooth(0.3, 2, since);
  }
  const run = clamp(len(j.vel) / 4);
  if (j.work) return hands(want, j);
  if (j.air) {
    const rise = dot(j.vel, j.up), left = j.mark.on ? j.mark.t : 1, left0 = Math.max(0.4, left + 2 * Math.max(0, -rise / gravity(j.r)) + 0.5);
    want.set(P.meet);
    mix(want, P.bound, run * (0.65 + 0.35 * j.flow) * smooth(0.05, 0.6, left), j.strides % 2 === 0);
    want[LX + 1] += 0.08 * (1 - left / left0);
    want[RX + 1] += 0.08 * (1 - left / left0);
    return 5;
  }
  want.set(P.stand);
  want[HIGH] += 0.004 * Math.sin(t * 1.4);
  want[LOOK] = 0.24 * Math.sin(t * 0.21) * (1 - run);
  // Out of the sky the knees take the blow, and the body takes its time to stand up.
  const fresh = j.strides === (j.trodden ?? 0), down = fresh ? 1 - smooth(0.5, 2.1, j.since) : 0;
  mix(want, P.crouch, j.squat * (1 - down));
  mix(want, P.absorb, down * smooth(-0.04, 0.2, j.since));
  return !fresh ? 10 : 4 + 6 * smooth(1.2, 2.4, j.since); // the arms sink after the boots have met the ground
}

/** Both hands at work with the flag. */
function hands(want, j) {
  const { t, take } = j.work, P = POSES;
  if (take) {
    want.set(P.stand);
    mix(want, P.strike, 0.75 * smooth(0, 0.25, t));
    mix(want, P.lift, smooth(GRAB, GRAB + 0.4, t));
    mix(want, P.grasp, smooth(GRAB + 0.4, TAKE - 0.1, t));
    return 9;
  }
  want.set(P.stand);
  mix(want, P.grasp, smooth(0, 0.2, t));
  mix(want, P.lift, smooth(0.4, 0.7, t));
  if (t > STRIKE - 0.13) want.set(P.strike);
  mix(want, P.stand, smooth(LET_GO - 0.1, LET_GO + 0.2, t));
  return t > STRIKE - 0.13 && t < LET_GO ? 24 : 11;
}
