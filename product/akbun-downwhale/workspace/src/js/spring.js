// Motion that starts and stops softly: a weight on a damped spring, solved exactly for any frame time.

import { wrapAngle } from './math.js';

/** One critically damped step: x and v are what is left to go, w how quickly it goes. */
export function settle(x, v, w, dt) {
  const e = Math.exp(-w * dt);
  const j = v + w * x;
  return [(x + j * dt) * e, (v - w * j * dt) * e];
}

/** A number that follows a target without a jump in place or in speed. */
export class Spring {
  constructor(x = 0, round = false) {
    this.set(x);
    this.round = round; // an angle takes the short way
  }
  set(x) {
    this.x = x;
    this.v = 0;
  }
  to(target, w, dt) {
    const off = this.round ? wrapAngle(this.x - target) : this.x - target;
    const [x, v] = settle(off, this.v, w, dt);
    this.x = target + x;
    this.v = v;
    return this.x;
  }
}

/** Knocked, it swings a little and comes to rest at nothing. */
export class Bounce {
  constructor(stiff, damp) {
    this.stiff = stiff;
    this.damp = damp;
    this.x = this.v = 0;
  }
  hit(v) {
    this.v += v;
  }
  update(dt) {
    for (let left = dt; left > 1e-6; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.v += (-this.stiff * this.x - this.damp * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}
