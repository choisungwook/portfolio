// Fingers on the glass: the first one down steers, a short tap or a flick up of any of them jumps, and one that is put
// down in the air holds the board.

import { grabOf } from './tricks.js';

export class Fingers {
  constructor() {
    this.all = new Map();
  }

  down(id, x, y, now, flying = false) {
    this.all.set(id, { x, y, at: now, dx: 0, dy: 0, flying });
  }

  move(id, x, y) {
    const f = this.all.get(id);
    if (f) Object.assign(f, { dx: x - f.x, dy: y - f.y });
  }

  /** Says whether that was a tap, or a flick up, which is what many try first for a jump. */
  up(id, now) {
    const f = this.all.get(id);
    this.all.delete(id);
    if (!f || now - f.at > 300) return false;
    const tap = now - f.at < 260 && Math.hypot(f.dx, f.dy) < 14;
    return tap || (f.dy < -36 && -f.dy > Math.abs(f.dx) * 1.5);
  }

  drop(id) {
    this.all.delete(id);
  }

  clear() {
    this.all.clear();
  }

  /** Back on the snow: a finger that held the board may steer, from where it is now. */
  land() {
    for (const f of this.all.values())
      if (f.flying) Object.assign(f, { flying: false, x: f.x + f.dx, y: f.y + f.dy, dx: 0, dy: 0 });
  }

  /** The finger that steers, if there is one. */
  get steering() {
    return [...this.all.values()].find((f) => !f.flying);
  }

  /** Which grab a finger asks for, once it is clear that it is not a tap. */
  grab(now) {
    for (const f of this.all.values()) if (f.flying && now - f.at > 120) return grabOf(f.dx, f.dy);
    return null;
  }
}
