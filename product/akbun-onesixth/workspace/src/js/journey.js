// The traveller: drifting, falling to the Moon, running on it, and leaving it. No drawing, no clock and no
// browser in here. A step takes what the hands do and moves the world on by STEP seconds.

import { RING, R, toPlane, toSphere } from './ground.js';
import { angle, back, clamp, copy, cross, dot, ease, facing, len, lerp, mad, norm, scale, set, smooth, spin, square, toward, up, vec } from './math.js';

export const STEP = 1 / 120;
export const G = 1.62; // metres per second squared on the ground
export const GM = G * R * R;
export const HOLD = 2.3 * R; // where the Moon takes hold
export const EDGE = 16 * R; // nothing is out there
export const START = 10 * R;
export const FAST = 300;
export const PUSH = 18; // m/s² from the pack
/**
 * The flag, in seconds after the key: struck into the ground, let go, and the hands free again. Then,
 * for taking it back: the hands close on it, and it is on the back again.
 */
export const STRIKE = 1.15, LET_GO = 1.6, DONE = 1.95, GRAB = 0.4, TAKE = 1.3;
/** Where it goes in, from the traveller: ahead, and to the left. */
export const AHEAD = 0.62, ASIDE = 0.1;
export const LAUNCH = 112; // well above what it takes to leave for good
export const ESCAPE = Math.sqrt(2 * G * R);

export const gravity = (r) => GM / (r * r);
/** What the hands ask for. `jump` is held down or not; `turned` and `tipped` are radians from a drag. */
export const hands = () => ({ turn: 0, tip: 0, push: 0, brake: 0, run: 0, jump: false, plant: false, turned: 0, tipped: 0 });

const A = vec(), B = vec(), C = vec(), F = vec(), U = vec(), P = vec(), Q = [0, 0, 0, 1], uv = [0, 0];
const SITE_UP = [0, 1, 0];
const STILL = hands();

export class Journey {
  constructor(ground, on = () => {}) {
    this.ground = ground;
    this.on = on;
    this.pos = vec();
    this.vel = vec();
    this.q = [0, 0, 0, 1]; // which way the body faces: -z ahead, y overhead
    this.fwd = vec();
    this.up = vec();
    this.head = vec(); // the way along the ground
    this.spin = [0, 0];
    this.mark = { u: 0, v: 0, t: 0, on: false }; // where the boots come down next, and when
    this.flag = { u: 0, v: 0, turn: vec(), planted: false };
    this.start();
  }

  start() {
    const tilted = 0.52, c = Math.hypot(RING.u, RING.v);
    set(this.up, (-RING.u / c) * Math.sin(tilted), Math.cos(tilted), (-RING.v / c) * Math.sin(tilted));
    scale(this.pos, this.up, START);
    scale(F, this.up, -1);
    square(U, SITE_UP, F);
    spin(F, F, cross(A, F, U), -0.09);
    spin(F, F, U, 0.2);
    square(U, U, F);
    facing(this.q, F, U);
    this.axes();
    scale(this.vel, F, 7);
    this.mode = 'drift';
    this.since = 0;
    this.spin[0] = this.spin[1] = 0;
    this.thrust = 0;
    this.flow = 0; // 0..1, how well the strides follow one another
    this.good = 0; // strides pushed off in time
    this.strides = 0;
    this.squat = 0;
    this.charge = 0;
    this.contact = 0;
    this.air = true;
    this.held = false;
    this.asked = 0; // seconds for which a push still counts
    this.flag.planted = false;
    this.work = null; // the hands are busy with the flag: { t, take }
    this.wish = 0; // seconds for which the wish for the flag still counts
    this.slowing = 0;
    this.landings = 0;
    this.trodden = 0; // strides before the last landing
    this.launches = 0;
    this.mark.on = false;
    this.measure();
  }

  get r() {
    return len(this.pos);
  }

  axes() {
    scale(this.fwd, back(this.fwd, this.q), -1);
    up(this.up, this.q);
  }

  measure() {
    toPlane(uv, this.pos);
    this.u = uv[0];
    this.v = uv[1];
    this.alt = this.r - R - this.ground.height(this.u, this.v);
    this.ring = Math.hypot(this.u - RING.u, this.v - RING.v);
  }

  enter(mode) {
    this.mode = mode;
    this.since = 0;
    this.on(mode);
  }

  step(hand, dt = STEP) {
    this.since += dt;
    this.pressed = hand.jump && !this.held;
    this.let = !hand.jump && this.held;
    this.held = hand.jump;
    this[this.mode](hand, dt);
    this.axes();
    this.measure();
    if (this.mode === 'fall' && this.alt <= 0) this.land();
    hand.turned = hand.tipped = 0; // asked for once, done once
    hand.plant = false;
  }

  // ---- space -----------------------------------------------------------------

  /** Turning has weight: the body goes on turning for a moment after the hands stop. */
  turning(hand, dt, rate) {
    const k = ease(1.9, dt);
    this.spin[0] += (-hand.turn * rate - this.spin[0]) * k;
    this.spin[1] += (hand.tip * rate - this.spin[1]) * k;
  }

  drift(hand, dt) {
    this.turning(hand, dt, 0.75);
    const yaw = this.spin[0] * dt + hand.turned, tip = this.spin[1] * dt + hand.tipped;
    copy(F, this.fwd);
    copy(U, this.up);
    spin(F, F, U, yaw);
    cross(A, F, U);
    spin(F, F, A, tip);
    spin(U, U, A, tip);
    facing(this.q, F, square(U, U, F));

    this.thrust += ((hand.push ? 1 : 0) - this.thrust) * ease(2.2, dt);
    const r = this.r, along = dot(this.vel, F);
    norm(A, this.pos);
    mad(this.vel, this.vel, A, -gravity(r) * dt);
    mad(this.vel, this.vel, F, this.thrust * PUSH * Math.max(0, 1 - (along / FAST) ** 2) * dt);
    if (hand.push) {
      // What does not point where you look fades, or a turn would take minutes.
      mad(B, this.vel, F, -dot(this.vel, F));
      mad(this.vel, this.vel, B, -ease(0.35 * this.thrust, dt));
    }
    this.slowing += ((hand.brake ? 1 : 0) - this.slowing) * ease(2.5, dt);
    if (hand.brake) scale(this.vel, this.vel, Math.exp(-0.55 * dt));
    const speed = len(this.vel);
    if (speed > FAST) scale(this.vel, this.vel, FAST / speed);
    const outward = dot(this.vel, A);
    if (r > EDGE && outward > 0) mad(this.vel, this.vel, A, -outward * ease(0.5, dt));
    mad(this.pos, this.pos, this.vel, dt);
    if (r < HOLD && (outward < 0 || r < 1.5 * R)) this.hold();
  }

  hold() {
    norm(A, this.pos);
    // Head for the site, or on as before when it lies right below.
    if (angle(A, SITE_UP) > 0.05) square(this.head, SITE_UP, A, this.fwd);
    else square(this.head, this.fwd, A, this.up);
    this.enter('fall');
  }

  /** The Moon pulls, and the suit brakes, so that the boots touch down softly and near the site. */
  fall(hand, dt) {
    this.turning(hand, dt, 0.8);
    this.thrust += (0 - this.thrust) * ease(2, dt);
    norm(A, this.pos);
    const r = this.r, off = angle(A, SITE_UP), alt = Math.max(0, this.alt);
    spin(this.head, this.head, A, this.spin[0] * dt + hand.turned);
    square(this.head, this.head, A, this.fwd);

    let down = -dot(this.vel, A);
    // Coming from behind, it goes round first and down later.
    const calm = Math.min(165, Math.sqrt(2 * 3.3 * alt)) + 1.4, want = calm * clamp(1.35 - off, 0.06, 1);
    down += gravity(r) * dt;
    const grip = ease(lerp(0.5, 4.5, smooth(900, 40, alt)), dt);
    down += clamp((want - down) * grip, -22 * dt, 9 * dt);

    square(B, SITE_UP, A, this.head); // the way to the site
    const left = Math.max(1.8, (0.9 * alt) / calm);
    const over = off < 0.004 ? 0 : Math.min(420, (off * r) / left);
    mad(C, this.vel, A, dot(this.vel, A) * -1); // sideways part
    const k = ease(lerp(0.7, 2.6, smooth(1200, 200, alt)), dt);
    set(C, lerp(C[0], B[0] * over, k), lerp(C[1], B[1] * over, k), lerp(C[2], B[2] * over, k));
    mad(this.vel, C, A, -down);
    mad(this.pos, this.pos, this.vel, dt);
    // The way round bends with the Moon, or speed would carry you off it.
    const round = len(C);
    norm(A, this.pos);
    if (round > 1e-6) mad(this.vel, scale(C, square(C, C, A, this.head), round), A, -down);

    // Face the ground at first, and come upright on the way.
    const lean = 1.35 * smooth(350, 2300, alt);
    mad(F, scale(F, this.head, Math.cos(lean)), A, -Math.sin(lean));
    mad(U, scale(U, A, Math.cos(lean)), this.head, Math.sin(lean));
    toward(this.q, facing(Q, F, U), ease(1.5 * smooth(0, 5, this.since), dt));
  }

  land() {
    norm(A, this.pos);
    const hit = -dot(this.vel, A);
    this.landings++;
    this.trodden = this.strides;
    this.flow = this.good = 0;
    this.touch(hit);
    this.enter('moon');
    this.on('landed', hit);
  }

  // ---- the ground --------------------------------------------------------------

  touch(hit) {
    toSphere(this.pos, this.u, this.v, R + this.ground.height(this.u, this.v));
    norm(A, this.pos);
    mad(this.vel, this.vel, A, -dot(this.vel, A));
    this.air = false;
    this.contact = 0;
    this.squat = clamp(0.3 + hit * 0.16, 0, 1);
    this.mark.on = false;
    this.on('touch', hit);
  }

  leave(rise) {
    norm(A, this.pos);
    mad(this.vel, this.vel, A, rise - dot(this.vel, A));
    this.air = true;
    this.charge = 0;
    this.on('leave', rise);
  }

  moon(asks, dt) {
    norm(A, this.pos);
    this.thrust += (0 - this.thrust) * ease(3, dt);
    // Asked for in the air, the flag is seen to once the boots are down and the body stands. Asked for twice, it
    // is not undone at once.
    this.wish = this.work ? 0 : asks.plant ? 2.5 : this.air ? this.wish : Math.max(0, this.wish - dt);
    if (this.wish > 0 && !this.air && !this.may) this.wish = 0;
    const busy = Boolean(this.work) || (this.wish > 0 && !this.air), hand = busy ? STILL : asks;
    if (busy) {
      this.pressed = this.let = false;
      this.spin[0] = 0;
    }
    this.turning(hand, dt, 1.7);
    spin(this.head, this.head, A, this.spin[0] * dt + (busy ? 0 : asks.turned));
    square(this.head, this.head, A, this.fwd);
    toward(this.q, facing(Q, this.head, A), ease(5, dt));
    this.asked = this.pressed ? 0.45 : Math.max(0, this.asked - dt);
    if (this.wish > 0 && !this.air && !this.work && len(this.vel) < 0.12) this.plant();
    if (this.work) this.labour(dt);
    if (this.air) this.float(dt);
    else this.stand(hand, dt);
    this.stones();
  }

  /** Between two steps there is only gravity. */
  float(dt) {
    const g = gravity(this.r);
    mad(this.vel, this.vel, A, -g * dt);
    mad(B, this.vel, A, -dot(this.vel, A));
    const speed = len(B);
    if (speed > 0.2) {
      // A little of the way is steered in the air, or every turn would wait for the ground.
      const k = ease(0.9, dt);
      mad(this.vel, this.vel, B, -k);
      mad(this.vel, this.vel, this.head, speed * k);
      // The ring takes the speed out of a runner, who would fly right through it.
      if (this.ring < RING.r) mad(this.vel, this.vel, B, speed > 1 ? -ease(1.6, dt) : 0);
    }
    mad(this.pos, this.pos, this.vel, dt);
    this.squat += (0 - this.squat) * ease(3, dt);
    this.measure();
    norm(A, this.pos);
    const rise = dot(this.vel, A);
    if (this.alt <= 0 && rise < 0) return this.touch(-rise);
    if (this.alt < 0) {
      // Running into a slope: it carries you up.
      mad(this.vel, this.vel, A, clamp(-this.alt / dt - rise, 0, 0.6));
      toSphere(this.pos, this.u, this.v, R + this.ground.height(this.u, this.v));
    }
    this.foresee(rise, g);
  }

  foresee(rise, g) {
    const m = this.mark;
    let alt = this.alt;
    for (let i = 0; i < 3; i++) {
      m.t = (rise + Math.sqrt(Math.max(0, rise * rise + 2 * g * Math.max(0, alt)))) / g;
      mad(P, this.pos, this.vel, m.t);
      toPlane(uv, P);
      m.u = uv[0];
      m.v = uv[1];
      alt = this.r - R - this.ground.height(m.u, m.v);
    }
    m.on = true;
  }

  stand(hand, dt) {
    this.contact += dt;
    const inRing = this.ring < RING.r;
    if (inRing && hand.jump) {
      if (this.charge === 0) this.on('charge');
      this.charge = Math.min(1, this.charge + dt / 1.7);
      this.squat += (0.95 - this.squat) * ease(3, dt);
    } else {
      if (this.let && this.charge >= 1) return this.go();
      if (this.let && this.charge > 0.05) return this.leave(1.4 + this.charge * 2);
      this.charge = Math.max(0, this.charge - dt);
      this.squat += (0 - this.squat) * ease(this.contact < 0.12 ? 1 : 4.5, dt);
    }
    if (hand.run > 0.15 && !this.charge) {
      if (this.contact > 0.14) this.stride(hand.run);
    } else {
      scale(this.vel, this.vel, Math.exp(-4.2 * dt));
      this.flow = Math.max(0, this.flow - dt * 0.8);
      if (this.pressed && !inRing) return this.leave(2.9);
    }
    mad(this.pos, this.pos, this.vel, dt);
    this.measure();
    toSphere(this.pos, this.u, this.v, R + this.ground.height(this.u, this.v));
  }

  /** Off again. A push in time with the boots carries further than the one before. */
  stride(share) {
    if (this.asked > 0) {
      this.flow = Math.min(1, this.flow + 0.3);
      this.good++;
      this.on('beat', this.flow);
    } else this.flow = Math.max(0, this.flow - 0.13);
    this.asked = 0;
    this.strides++;
    const inside = this.ring < RING.r, speed = len(this.vel), goal = inside ? 1.6 : lerp(3.3, 9.6, this.flow) * lerp(0.6, 1, share);
    scale(this.vel, this.head, lerp(speed, goal, 0.6));
    this.leave(inside ? 0.7 : lerp(0.95, 1.8, this.flow));
  }

  stones() {
    const k = this.ground.rocks;
    for (let i = 0; i < k.length; i += 6) {
      const size = k[i + 2], du = this.u - k[i], dv = this.v - k[i + 1], near = size * 0.75 + 0.25;
      if (size < 0.75 || Math.abs(du) > near || Math.abs(dv) > near) continue;
      const d = Math.hypot(du, dv);
      if (d >= near || this.alt > size) continue;
      const s = near / (d || 1);
      const h = this.r;
      toSphere(this.pos, k[i] + du * s, k[i + 1] + dv * s, h);
      this.measure();
    }
  }

  /** Begins to plant the flag, or to take it back. */
  plant() {
    this.wish = 0;
    const f = this.flag;
    if (!this.may) return;
    if (!f.planted) {
      norm(A, this.pos);
      cross(B, A, this.head);
      mad(P, mad(P, this.pos, this.head, AHEAD), B, ASIDE);
      toPlane(uv, P);
      f.u = uv[0];
      f.v = uv[1];
      copy(f.turn, this.head);
      this.work = { t: 0, take: false };
      this.on('lift');
    } else this.work = { t: 0, take: true };
  }
  labour(dt) {
    const w = this.work, before = w.t;
    w.t += dt;
    if (!w.take && before < STRIKE && w.t >= STRIKE) {
      this.flag.planted = true;
      this.on('planted');
    }
    if (w.take && before < GRAB && w.t >= GRAB) {
      this.flag.planted = false;
      this.on('taken');
    }
    if (w.t >= (w.take ? TAKE : DONE)) this.work = null;
  }

  /** Whether the flag can be planted here, or taken back. */
  get may() {
    return this.flag.planted ? this.byFlag : this.mode === 'moon' && this.ring > RING.r + 1;
  }

  get byFlag() {
    return this.flag.planted && this.mode === 'moon' && Math.hypot(this.u - this.flag.u, this.v - this.flag.v) < 3;
  }

  // ---- away ------------------------------------------------------------------

  go() {
    this.launches++;
    this.work = null;
    this.wish = 0;
    this.leave(2);
    this.charge = 0;
    this.enter('launch');
  }

  launch(hand, dt) {
    norm(A, this.pos);
    this.turning(hand, dt, 0.6);
    mad(this.vel, this.vel, A, -gravity(this.r) * dt);
    if (this.since < 0.7) mad(this.vel, this.vel, A, (LAUNCH / 0.7) * dt);
    mad(this.pos, this.pos, this.vel, dt);
    this.squat += (0 - this.squat) * ease(6, dt);
    spin(this.head, this.head, A, this.spin[0] * dt + hand.turned);
    square(this.head, this.head, A, this.fwd);
    // Look up at first, then back down at what is left behind.
    const lean = 1.45 * smooth(3.5, 13, this.since);
    mad(F, scale(F, this.head, Math.cos(lean)), A, -Math.sin(lean));
    mad(U, scale(U, A, Math.cos(lean)), this.head, Math.sin(lean));
    toward(this.q, facing(Q, F, U), ease(1.4, dt));
    if (this.r > HOLD * 1.02) {
      this.spin[0] = this.spin[1] = 0;
      this.enter('drift');
    }
  }
}
