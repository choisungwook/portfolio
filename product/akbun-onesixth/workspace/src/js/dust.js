// Specks: the few that drift in space, and the dust that boots throw up. Without air every grain flies the
// same clean curve and falls at once. All room is taken at the start.

import { R, toPlane, toSphere } from './ground.js';
import { G } from './journey.js';
import { cross, len, mad, norm, rng, scale, set, smooth, vec } from './math.js';

export const GRAINS = 900;
export const MOTES = 420;
export const PUFFS = 110;
export const CLOD = 1; // added to the brightness of a grain, it makes the grain a soft handful of soil
export const PRINTS = 72;
const n = vec(), a = vec(), b = vec(), p = vec(), uv = [0, 0];
const LAST = 0.62; // seconds that a puff of gas can be seen

export class Dust {
  constructor(ground) {
    this.ground = ground;
    this.r = rng(5);
    this.grains = new Float32Array(GRAINS * 4);
    this.vel = new Float32Array(GRAINS * 3);
    this.floor = new Float32Array(GRAINS);
    this.next = 0;
    this.alive = 0;
    this.prints = new Float32Array(PRINTS * 8);
    this.printed = 0;
    this.version = 1; // a renderer compares this with what it has drawn
    this.motes = new Float32Array(MOTES * 4);
    this.home = Float32Array.from({ length: MOTES * 3 }, () => this.r() * 60);
    this.flown = vec();
    this.trail = vec(); // how far a mote moves past while the eye holds one picture
    this.puffs = new Float32Array(PUFFS * 4); // gas from the pack, as seen from the traveller
    this.blown = new Float32Array(PUFFS * 4); // its speed, and the seconds left
    this.puff = 0;
    this.due = 0;
    this.gas = 0;
  }

  /** hard: how strongly the boots met the ground. */
  kick(pos, vel, hard) {
    norm(n, pos);
    cross(a, n, [0.3, 0.2, 0.9]);
    norm(a, a);
    cross(b, n, a);
    const many = Math.min(110, 12 + hard * 16);
    for (let i = 0; i < many; i++) {
      const k = this.next, w = this.r() * Math.PI * 2, s = (0.25 + this.r()) * (0.35 + hard * 0.22), up = this.r() * (0.45 + hard * 0.2);
      this.next = (k + 1) % GRAINS;
      for (let q = 0; q < 3; q++) {
        this.grains[k * 4 + q] = pos[q] + n[q] * 0.04 + (a[q] * Math.cos(w) + b[q] * Math.sin(w)) * 0.16;
        this.vel[k * 3 + q] = (a[q] * Math.cos(w) + b[q] * Math.sin(w)) * s + n[q] * up + vel[q] * 0.22 * this.r();
      }
      this.grains[k * 4 + 3] = 0.25 + this.r() * 0.5;
      this.floor[k] = len(pos) - 0.02;
    }
  }

  /**
   * The ground where the flag goes in: a low ring that runs out fast, and a crown that stands up and takes
   * seconds to come down. Nothing hangs in a cloud, because there is no air to hold it.
   */
  burst(at, much = 1) {
    norm(n, at);
    cross(a, n, [0.3, 0.2, 0.9]);
    norm(a, a);
    cross(b, n, a);
    for (let i = 0; i < 720 * much; i++) {
      const k = this.next, w = this.r() * Math.PI * 2, crown = i % 5 < 2, c = Math.cos(w), s = Math.sin(w);
      const out = crown ? 0.25 + 0.75 * this.r() : 1.1 + 2.3 * this.r(), rise = crown ? 1.3 + 2.1 * this.r() ** 2 : 0.25 + 0.75 * this.r(), from = 0.04 + 0.14 * this.r();
      this.next = (k + 1) % GRAINS;
      for (let q = 0; q < 3; q++) {
        const side = a[q] * c + b[q] * s;
        this.grains[k * 4 + q] = at[q] + n[q] * 0.03 + side * from;
        this.vel[k * 3 + q] = side * out * (0.4 + 0.6 * much) + n[q] * rise * much;
      }
      this.grains[k * 4 + 3] = i % 2 ? 0.5 + 0.5 * this.r() : CLOD + 0.3 + 0.4 * this.r();
      this.floor[k] = len(at) - 0.03;
    }
  }

  /** A boot's mark, a little left or right of the way. */
  print(j, side) {
    norm(n, j.pos);
    cross(a, j.head, n);
    mad(p, j.pos, a, side * 0.15);
    toPlane(uv, p);
    toSphere(p, uv[0], uv[1], R + this.ground.height(uv[0], uv[1]) + 0.025);
    const o = (this.printed++ % PRINTS) * 8;
    this.prints.set(p, o);
    this.prints[o + 3] = 1;
    this.prints.set(j.head, o + 4);
    this.version++;
  }

  update(j, dt) {
    this.alive = 0;
    for (let k = 0; k < GRAINS; k++) {
      if (this.grains[k * 4 + 3] <= 0) continue;
      const o = k * 4, x = this.grains[o], y = this.grains[o + 1], z = this.grains[o + 2], l = Math.sqrt(x * x + y * y + z * z), g = (G * dt) / l;
      this.vel[k * 3] -= x * g;
      this.vel[k * 3 + 1] -= y * g;
      this.vel[k * 3 + 2] -= z * g;
      this.grains[o] += this.vel[k * 3] * dt;
      this.grains[o + 1] += this.vel[k * 3 + 1] * dt;
      this.grains[o + 2] += this.vel[k * 3 + 2] * dt;
      if (l < this.floor[k]) this.grains[o + 3] = 0;
      else this.alive++;
    }
    // At hundreds of metres a second single specks would only flicker, so they pass more slowly than you fly.
    const v = len(j.vel);
    scale(a, j.vel, 1 / (1 + v / 34));
    mad(this.flown, this.flown, a, dt);
    scale(this.trail, a, 0.03 + 0.06 * j.thrust);
    for (let k = 0; k < MOTES; k++) {
      let near = 1;
      for (let q = 0; q < 3; q++) {
        let c = (this.home[k * 3 + q] - this.flown[q]) % 60;
        if (c < 0) c += 60;
        this.motes[k * 4 + q] = c - 30;
        near = Math.min(near, (30 - Math.abs(c - 30)) / 8);
      }
      this.motes[k * 4 + 3] = near * 0.6;
    }
  }

  /** Two thin jets from the pack: behind while it pushes, and downward while it brakes the fall. */
  jet(j, suit, dt) {
    this.gas = 0;
    for (let k = 0; k < PUFFS; k++) {
      const o = k * 4, left = this.blown[o + 3] - dt;
      this.blown[o + 3] = left;
      this.puffs[o + 3] = left > 0 ? 0.3 * (left / LAST) ** 1.4 : 0;
      if (left <= 0) continue;
      for (let q = 0; q < 3; q++) this.puffs[o + q] += this.blown[o + q] * dt;
      this.gas++;
    }
    const falling = j.mode === 'fall', hard = falling ? 0.75 * smooth(1300, 700, j.alt) * smooth(0.5, 4, j.alt) : j.mode === 'drift' ? j.thrust : 0;
    this.due = hard > 0.08 ? this.due + dt * 170 * hard : 0;
    const m = suit.list[1]; // the bone that carries the pack
    cross(a, j.fwd, j.up);
    if (falling) norm(b, j.pos);
    else for (let q = 0; q < 3; q++) b[q] = j.fwd[q];
    for (; this.due >= 1; this.due--) {
      const o = (this.puff++ % PUFFS) * 4, side = this.puff % 2 ? 0.1 : -0.1, fast = 3.2 + 2.4 * this.r(), wide = 0.8;
      for (let q = 0; q < 3; q++) {
        this.puffs[o + q] = m[q] * side + m[4 + q] * 1.1 + m[8 + q] * -0.3 + m[12 + q];
        this.blown[o + q] = -b[q] * fast + a[q] * (this.r() - 0.5) * wide + j.up[q] * (this.r() - 0.62) * wide;
      }
      this.puffs[o + 3] = 0.3;
      this.blown[o + 3] = LAST * (0.6 + 0.4 * this.r());
      this.gas++;
    }
  }

  clear() {
    this.puffs.fill(0);
    this.blown.fill(0);
    this.grains.fill(0);
    this.prints.fill(0);
    this.printed = 0;
    this.version++;
    set(this.flown, 0, 0, 0);
  }
}
