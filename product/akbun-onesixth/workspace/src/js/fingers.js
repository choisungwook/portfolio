// Fingers on the glass. The first one steers. Any other pushes, and so does the button.

import { clamp } from './math.js';

export class Fingers {
  constructor() {
    this.all = new Map();
    this.button = new Set();
  }
  down(id, x, y) {
    this.all.set(id, { x, y, nx: x, ny: y });
  }
  /** Returns how far the steering finger went, or null. */
  move(id, x, y) {
    const f = this.all.get(id);
    if (!f) return null;
    const by = [x - f.nx, y - f.ny];
    f.nx = x;
    f.ny = y;
    return this.first === f ? by : null;
  }
  /** What was a drag until now is a stick from now on, and a stick begins at rest. */
  rest() {
    for (const f of this.all.values()) {
      f.x = f.nx;
      f.y = f.ny;
    }
  }
  up(id) {
    this.all.delete(id);
    this.button.delete(id);
  }
  press(id) {
    this.button.add(id);
  }
  clear() {
    this.all.clear();
    this.button.clear();
  }
  get first() {
    return this.all.values().next().value;
  }
  get pushing() {
    return this.button.size > 0 || this.all.size > 1;
  }
  /** On the ground the finger is a stick: up to run, sideways to turn. */
  get run() {
    const f = this.first;
    return f ? clamp((f.y - f.ny - 12) / 46) : 0;
  }
  get turn() {
    const f = this.first;
    if (!f) return 0;
    const d = f.nx - f.x;
    return clamp((Math.abs(d) - 10) / 70) * Math.sign(d);
  }
}
