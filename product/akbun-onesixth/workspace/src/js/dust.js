// Specks: the few that drift in space, and the dust that boots throw up. Without air every grain flies the
// same clean curve and falls at once. All room is taken at the start.

import { R, toPlane, toSphere } from './ground.js';
import { G } from './journey.js';
import { cross, len, mad, norm, rng, scale, set, vec } from './math.js';

export const GRAINS = 320;
export const MOTES = 150;
export const PRINTS = 72;
const n = vec(), a = vec(), b = vec(), p = vec(), uv = [0, 0];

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
    mad(this.flown, this.flown, scale(a, j.vel, 1 / (1 + v / 9)), dt);
    for (let k = 0; k < MOTES; k++) {
      let near = 1;
      for (let q = 0; q < 3; q++) {
        let c = (this.home[k * 3 + q] - this.flown[q]) % 60;
        if (c < 0) c += 60;
        this.motes[k * 4 + q] = c - 30;
        near = Math.min(near, (30 - Math.abs(c - 30)) / 8);
      }
      this.motes[k * 4 + 3] = near * 0.5;
    }
  }

  clear() {
    this.grains.fill(0);
    this.prints.fill(0);
    this.printed = 0;
    this.version++;
    set(this.flown, 0, 0, 0);
  }
}
