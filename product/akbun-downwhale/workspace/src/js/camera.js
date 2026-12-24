// Where the picture is taken from. Every view is an angle, a distance and a height about the rider, so
// that going from one to the next walks round the rider and never through. No picture here: it runs in a test.

import { add, clamp, lerp, mad, smooth, wrapAngle } from './math.js';
import { Bounce, Spring, settle } from './spring.js';

const PARTS = ['ang', 'dist', 'h', 'lx', 'ly', 'lz', 'fov', 'roll'];

/**
 * A goal: { name, ang, dist, h, lx, ly, lz, fov, roll, settle }. `l` is the point looked at, from the rider.
 * When the name changes, what is left between the old view and the new one dies away; the picture keeps its
 * place and its speed at that moment, whatever the two views are.
 */
export class Camera {
  constructor(mountain) {
    this.mountain = mountain;
    this.cut();
  }

  /** The next picture is somewhere else. Only behind a closed curtain. */
  cut() {
    this.at = null;
  }

  update(goal, pos, vel, dt) {
    if (!this.at) {
      this.at = {};
      this.speed = {};
      this.off = {};
      this.pull = {};
      for (const k of PARTS) {
        this.at[k] = goal[k];
        this.speed[k] = this.off[k] = this.pull[k] = 0;
      }
      this.name = goal.name;
      this.w = 1;
      this.anchor = [...pos];
      this.drift = [...vel];
      this.rise = 0;
      this.free = new Spring(1);
    }
    if (goal.name !== this.name) {
      for (const k of PARTS) {
        this.off[k] = k === 'ang' ? wrapAngle(this.at[k] - goal[k]) : this.at[k] - goal[k];
        this.pull[k] = this.speed[k];
      }
      this.name = goal.name;
      this.w = goal.settle;
    }
    const a = this.at;
    for (const k of PARTS) {
      [this.off[k], this.pull[k]] = settle(this.off[k], this.pull[k], this.w, dt);
      const next = goal[k] + this.off[k];
      this.speed[k] = (k === 'ang' ? wrapAngle(next - a[k]) : next - a[k]) / dt;
      a[k] = next;
    }
    this.follow(pos, vel, dt);
    const d = Math.max(a.dist, 1.4);
    const eye = add(this.anchor, [Math.sin(a.ang) * d, a.h, Math.cos(a.ang) * d]);
    // While it walks round, the picture stays on the rider; it looks ahead once it is nearly there.
    const free = this.free.to(1 - smooth(0.05, 1.1, Math.abs(this.off.ang)), 4, dt);
    const look = add(this.anchor, [a.lx * free, a.ly, a.lz * free]);
    // Out of the snow at once, and back down slowly.
    const m = this.mountain;
    const floor = Math.max(m.height(eye[0], eye[2]), m.height(lerp(eye[0], pos[0], 0.2), lerp(eye[2], pos[2], 0.2))) + 0.75;
    const need = Math.max(0, floor - eye[1]);
    this.rise = Math.max(need, this.rise * Math.exp(-2.2 * dt));
    eye[1] += this.rise;
    return { eye, look, fov: a.fov, roll: a.roll };
  }

  /** The rider's place, without the knocks: along at any steady speed, a little late when that changes. */
  follow(pos, vel, dt) {
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      for (let k = 0; k < 3; k++) {
        const w = k === 1 ? 7 : 10;
        const at = pos[k] - vel[k] * (left - h); // where the rider was then
        this.drift[k] += (w * w * (at - this.anchor[k]) + 2 * w * (vel[k] - this.drift[k])) * h;
        this.anchor[k] += this.drift[k] * h;
      }
    }
  }
}

/**
 * Behind the board: nearer the snow and further back as it goes faster, round to the side for a grab and in deep
 * snow. In a jump it stays below, or the rider would hang in the same place of the picture and not seem to rise.
 */
export class Chase {
  constructor() {
    this.heading = new Spring(0, true);
    this.back = new Spring(4.6);
    this.air = new Spring(0);
    this.grab = new Spring(0);
    this.below = new Spring(0);
    this.still = new Spring(0);
    this.drop = new Spring(0);
    this.roll = new Spring(0);
    this.fov = new Spring(0.98);
    this.dip = new Bounce(170, 15);
  }

  /** The way the board points, at once. Only behind a closed curtain. */
  reset(yaw) {
    this.heading.set(yaw);
    for (const s of [this.air, this.grab, this.below, this.still, this.drop, this.roll]) s.set(0);
    this.back.set(4.6);
    this.fov.set(0.98);
    this.dip.x = this.dip.v = 0;
  }

  thump(v) {
    this.dip.hit(-clamp(v * 0.32, 0, 2.6));
  }

  goal(ride, mountain, { wide, calm }, dt) {
    const v = ride.speed;
    const quick = clamp(v / 30);
    const way = v > 1.5 ? Math.atan2(ride.vel[0], -ride.vel[2]) : ride.yaw;
    const yaw = this.heading.to(way, 4.4, dt);
    const f = [Math.sin(yaw), 0, -Math.cos(yaw)];
    const air = this.air.to(!ride.grounded && ride.airTime > 0.1 ? 1 : 0, 5, dt);
    const grab = this.grab.to(ride.grab ? 1 : 0, 5, dt);
    const p = ride.pos;
    const high = ride.grounded ? 0 : Math.max(0, p[1] - mountain.height(p[0], p[2]));
    const below = this.below.to(2.6 * (1 - Math.exp(-high * 0.45)), 5, dt);
    const still = this.still.to(ride.still, 1.6, dt);
    const ahead = mountain.height(p[0] + f[0] * 16, p[2] + f[2] * 16) - p[1];
    const drop = this.drop.to(clamp(ahead * 0.5, -6, 1), 3.4, dt);
    const dip = this.dip.update(dt) * (calm ? 0.3 : 1);
    const l = add(mad([0, 0, 0], f, 0.8 + 8.2 * (1 - grab) ** 2 * (1 - 0.88 * still)), [0, 1.3 + drop * (1 - air * 0.35 - grab * 0.4) + dip * 0.6 - below * 0.6, 0]);
    return {
      name: 'ride', settle: 1.9,
      ang: -yaw + grab * (wide ? 0.62 : 0.4) + still * (1 - grab) * (wide ? 0.7 : 0.4), // a phone held upright shows little to the side
      dist: this.back.to(lerp(4.4, 6.2, quick), 3, dt) + air * 0.9 - grab * 0.9 + still * 0.5,
      h: lerp(2.2, 2.6, quick) - air * 0.25 - grab * 0.55 - still * 0.7 - below + dip,
      lx: l[0], ly: l[1], lz: l[2],
      fov: this.fov.to(lerp(0.96, 1.2, clamp((v - 8) / 24)) * (wide ? 1 : 1.12), 3.4, dt),
      roll: this.roll.to(calm ? 0 : ride.lean * 0.085 * clamp(v / 14), 5, dt),
    };
  }
}

/** At the top: face to face with the rider, the mountains behind. */
export function titleGoal(yaw, time, { wide, calm }) {
  const t = calm ? 0 : time;
  const ang = -yaw + 2.2 + Math.sin(t * 0.11) * 0.16;
  // Look past the rider, who leaves room for the words.
  const side = wide ? 1.15 : 0;
  return {
    name: 'title', settle: 1.6, ang, dist: wide ? 4.3 : 5.4, h: 1.15 + Math.sin(t * 0.17) * 0.07,
    lx: -Math.cos(ang) * side, ly: wide ? 1.2 : 0.3, lz: Math.sin(ang) * side, fov: wide ? 0.66 : 0.78, roll: 0,
  };
}

/** At the bottom: round to the front, and slowly on. */
export function homeGoal(yaw, since) {
  return {
    name: 'home', settle: 1.5, ang: -yaw + 2.5 + since * 0.035, dist: 5.6, h: 1.55,
    lx: 0, ly: 1.15, lz: 0, fov: 0.86, roll: 0,
  };
}

/** Beside a chair on the rope: `at` is across, up and along from the hips of who sits in it. */
export function liftGoal(k, at, flat, turn) {
  const side = [-flat[2], 0, flat[0]];
  const c = Math.cos(turn), s = Math.sin(turn);
  const ex = at[0] * c - at[2] * s, ez = at[0] * s + at[2] * c;
  const x = side[0] * ex + flat[0] * ez, z = side[2] * ex + flat[2] * ez;
  return { name: `lift ${k}`, settle: 2, ang: Math.atan2(x, z), dist: Math.hypot(x, z), h: 0.7 + at[1], lx: 0, ly: 0.55, lz: 0, fov: 0.86, roll: 0 };
}

/** Whatever cannot be walked to is gone to behind white: it closes softly, the place changes, it opens softly. */
export class Curtain {
  constructor() {
    this.t = 1;
    this.next = null;
  }
  get busy() {
    return Boolean(this.next);
  }
  get value() {
    return smooth(0, 1, this.t);
  }
  /** Says whether it was free. */
  through(change) {
    if (this.next) return false;
    this.next = change;
    return true;
  }
  update(dt) {
    if (!this.next) this.t = Math.max(0, this.t - dt / 0.95);
    else if (this.t < 1) this.t = Math.min(1, this.t + dt / 0.5);
    else {
      const change = this.next;
      this.next = null;
      change();
    }
    return this.value;
  }
}
