// What hangs in the sky. None of it can be reached, and the four worlds make that felt: fly toward one and
// it grows for a while, as if it were near, and shrinks again as soon as you let go.

import { clamp, dot, ease, vec } from './math.js';

const at = (high, way) => {
  const h = (high * Math.PI) / 180, w = (way * Math.PI) / 180;
  return [Math.cos(h) * Math.cos(w), Math.sin(h), Math.cos(h) * Math.sin(w)];
};
const unit = (a) => a.map((x) => x / Math.hypot(...a));

/** size: radius in radians. pad: how much wider the square is than the world on it, for rings and air. */
export const WORLDS = [
  { name: 'ringed', kind: 0, dir: at(17, -98), size: 0.125, pad: 2.35, axis: unit([0.3, 0.86, 0.42]) },
  { name: 'blue', kind: 1, dir: at(17, -42), size: 0.04, pad: 1.25, axis: unit([0.36, 0.92, 0.1]) },
  { name: 'rust', kind: 2, dir: at(-64, 60), size: 0.013, pad: 1.1, axis: unit([0.1, 0.9, 0.3]) },
  { name: 'pale', kind: 3, dir: at(-34, -92), size: 0.05, pad: 1.25, axis: unit([0.8, 0.4, 0.3]) },
];
export const MOST = 1.55; // and no nearer

export class Longing {
  constructor() {
    this.grown = WORLDS.map(() => 1);
    this.reach = 0;
  }

  /** Returns how far a hand goes out toward the world straight ahead. */
  update(j, dt) {
    let facing = 0;
    for (let i = 0; i < WORLDS.length; i++) {
      const ahead = j.mode === 'drift' ? dot(j.fwd, WORLDS[i].dir) : 0;
      const seen = clamp((ahead - 0.9) / 0.08);
      facing = Math.max(facing, seen);
      const pull = seen * j.thrust;
      // The nearer it seems, the slower it comes.
      const to = 1 + (MOST - 1) * pull;
      this.grown[i] += (to - this.grown[i]) * ease(pull > 0.05 ? 0.09 : 0.05, dt);
    }
    this.reach += (facing * (1 - j.thrust) - this.reach) * ease(0.8, dt);
    return this.reach;
  }
}

/** Two directions that span a square facing the eye, kept from the first call on. */
export const FACES = WORLDS.map(({ dir }) => {
  const side = vec(), over = vec(), l = Math.hypot(dir[0], dir[2]);
  side[0] = -dir[2] / l; side[2] = dir[0] / l;
  over[0] = side[1] * dir[2] - side[2] * dir[1]; over[1] = side[2] * dir[0] - side[0] * dir[2]; over[2] = side[0] * dir[1] - side[1] * dir[0];
  return { side, over };
});
