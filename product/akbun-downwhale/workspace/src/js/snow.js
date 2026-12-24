// What the board does to the snow: the cut it leaves, and what flies up from it.

import { add, clamp, cross, mad, mul, norm, rng } from './math.js';
import { PUFFS } from './render.js';

const CUTS = 1300;
const STEPS = 3; // footprints at the top, always there
const PRINT = 10;

export class Tracks {
  constructor() {
    this.fixed = STEPS * 5 * PRINT * 3;
    this.data = new Float32Array((this.fixed + CUTS * 6) * 4);
    this.clear();
  }
  get count() {
    return this.fixed + this.used * 6;
  }
  clear() {
    this.data.fill(0);
    this.used = 0;
    this.wide = 0.15;
    this.next = 0;
    this.last = null;
  }

  /** Boot prints that lead up to where the rider stands. */
  prints(list) {
    let o = 0;
    for (const [x, z, a, l] of list.slice(0, STEPS * 5)) {
      const at = (k) => {
        const t = (k / PRINT) * Math.PI * 2;
        const u = Math.cos(t) * l, v = Math.sin(t) * l * 0.52;
        return [x + u * Math.cos(a) - v * Math.sin(a), z + u * Math.sin(a) + v * Math.cos(a), 1, 1];
      };
      for (let k = 0; k < PRINT; k++) for (const p of [[x, z, 0, 1], at(k), at(k + 1)]) this.data.set(p, 4 * o++);
    }
  }

  lift() {
    this.last = null;
    this.wide = 0.15;
  }

  /** A little further on: `wide` metres across, `deep` 0..1. */
  cut(pos, dir, wide, deep) {
    const side = norm([-dir[2], 0, dir[0]]);
    this.wide += (wide - this.wide) * 0.14; // the edge of a cut does not tremble
    wide = this.wide;
    const l = mad(pos, side, -wide), r = mad(pos, side, wide);
    const now = [l[0], l[2], r[0], r[2], deep, pos[0], pos[2]];
    const b = this.last;
    if (!b) {
      this.last = now;
      return;
    }
    const gone = Math.hypot(now[5] - b[5], now[6] - b[6]);
    if (gone < 0.22) return;
    this.last = now;
    if (gone > 3) return;
    const q = [
      [b[0], b[1], -1, b[4]], [b[2], b[3], 1, b[4]], [now[2], now[3], 1, deep],
      [b[0], b[1], -1, b[4]], [now[2], now[3], 1, deep], [now[0], now[1], -1, deep],
    ];
    const o = (this.fixed + this.next * 6) * 4;
    q.forEach((p, i) => void this.data.set(p, o + i * 4));
    this.next = (this.next + 1) % CUTS;
    this.used = Math.min(CUTS, this.used + 1);
  }
}

export class Puffs {
  constructor() {
    this.p = [];
    this.data = new Float32Array(PUFFS * 5);
    this.count = 0;
    this.r = rng(77);
    this.owed = 0;
  }

  add(pos, vel, size, life, alpha, rise = 0) {
    if (this.p.length >= PUFFS) this.p.shift();
    this.p.push({ pos: [...pos], vel: [...vel], size, life, t: 0, alpha, rise });
  }

  /** From under the edge, away from the turn. */
  spray(ride, amount, side, dt) {
    const v = ride.speed;
    this.owed += amount * (50 + v * 13) * dt;
    const f = norm(ride.vel);
    const right = cross(f, ride.normal);
    const r = this.r;
    while (this.owed > 1) {
      this.owed--;
      const along = (r() - 0.62) * 1.5;
      const out = -Math.sign(side || r() - 0.5);
      const pos = add(mad(ride.pos, f, along), mad(mul(right, out * (0.08 + r() * 0.12)), ride.normal, 0.03 + r() * 0.06));
      const k = 0.4 + r();
      const vel = add(mul(f, v * (0.25 + r() * 0.4)), add(mul(right, out * k * (1.2 + v * 0.14) * amount), mul(ride.normal, k * (0.7 + v * 0.10 * amount))));
      this.add(pos, vel, 0.05 + r() * 0.12 + amount * 0.07, 0.35 + r() * 0.75, 0.16 + amount * 0.4 * r());
    }
  }

  burst(pos, vel, up, n, force) {
    const r = this.r;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, k = force * (0.3 + r());
      this.add(mad(pos, up, 0.05), add(mul(vel, 0.3 + r() * 0.35), add([Math.cos(a) * k, 0, Math.sin(a) * k], mul(up, k * 0.8 * r()))), 0.09 + r() * 0.2, 0.5 + r() * 0.9, 0.5);
    }
  }

  /** In place: this runs for hundreds of them in every frame, and a phone pays for each new array. */
  update(dt) {
    const drag = Math.exp(-1.9 * dt);
    const d = this.data;
    let n = 0;
    for (const p of this.p) {
      p.t += dt;
      if (p.t >= p.life) continue;
      const { pos, vel } = p;
      vel[0] = vel[0] * drag + 0.5 * dt;
      vel[1] = vel[1] * drag + (p.rise - 4.2) * dt;
      vel[2] *= drag;
      const f = p.t / p.life;
      const o = n * 5;
      for (let k = 0; k < 3; k++) d[o + k] = pos[k] += vel[k] * dt;
      d[o + 3] = p.size * (1 + f * 3.2);
      d[o + 4] = p.alpha * (1 - f) * clamp(p.t * 30);
      this.p[n++] = p;
    }
    this.p.length = this.count = n;
  }
}
