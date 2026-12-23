// The traveller's suit: one skin made at the start, and its bones set anew every frame. A pose is a
// row of numbers. Each state only says which numbers it wants, and all of them are eased, so no state can
// make a limb jump.

import { cross, clamp, dot, ease, len, lerp, mad, mat, multiply, norm, basis, scale, set, smooth, square, sub, vec, copy } from './math.js';
import { gravity } from './journey.js';
import { Builder, wrap } from './shapes.js';

// Made facing +z, so the left side is +x.
const SIDES = [1, -1].map((s) => ({
  shoulder: [s * 0.205, 1.43, 0], elbow: [s * 0.36, 1.2, 0], wrist: [s * 0.5, 0.985, 0],
  socket: [s * 0.1, 0.9, 0], knee: [s * 0.125, 0.5, 0.012], ankle: [s * 0.14, 0.13, 0], toe: [s * 0.14, 0.07, 0.17],
}));
const BIND = [
  [[0, 0.92, 0], [0, 1.1, 0]], [[0, 1.1, 0], [0, 1.48, 0]], [[0, 1.5, 0], [0, 1.8, 0]],
  ...SIDES.flatMap((s) => [[s.shoulder, s.elbow], [s.elbow, s.wrist], [s.socket, s.knee], [s.knee, s.ankle], [s.ankle, s.toe]]),
];
const HINT = [[1, 0, 0], [1, 0, 0], [1, 0, 0], ...[0, 1].flatMap(() => [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1], [1, 0, 0]])];
const apart = (a, b) => len(sub(vec(), a, b));
const UPPER = apart(SIDES[0].shoulder, SIDES[0].elbow), FORE = apart(SIDES[0].elbow, SIDES[0].wrist);
const THIGH = apart(SIDES[0].socket, SIDES[0].knee), SHIN = apart(SIDES[0].knee, SIDES[0].ankle);
export const BONES = 14;
const STAFF = 13;
export const POLE = { x: 0.15, top: 2.66, wide: 1.0, high: 0.62 };

const WHITE = [238, 236, 230], JOINT = [142, 146, 156], GLOVE = [96, 101, 114], PACK = [206, 207, 208], GOLD = [246, 170, 52], SOLE = [70, 73, 82];

export function suitMesh() {
  const b = new Builder(26000), cloth = [0.06, 0, 0, 0], shell = [0.75, 0, 0, 0];
  const shapes = [
    { a: [0, 1.12, 0], b: [0, 1.36, 0], r: [0.182, 0.2], color: WHITE, bones: [0, 1], blend: 0.14, soft: 0.05, aux: cloth },
    { a: [0, 1.42, 0], e: [0.225, 0.085, 0.14], color: WHITE, bones: [1], soft: 0.05, aux: cloth },
    { a: [0, 0.94, 0], e: [0.185, 0.13, 0.165], color: WHITE, bones: [0], soft: 0.05, aux: cloth },
    { a: [0, 1.035, 0], e: [0.2, 0.026, 0.185], color: JOINT, bones: [0], soft: 0.012, over: 0.004, aux: cloth },
    { a: [0, 1.5, 0], e: [0.142, 0.03, 0.142], color: JOINT, bones: [1], soft: 0.01, over: 0.003, aux: shell },
    { a: [0, 1.665, 0.005], e: [0.178, 0.182, 0.182], color: WHITE, bones: [2], soft: 0.012, aux: shell },
    { a: [0, 1.668, 0.07], e: [0.153, 0.122, 0.136], color: [30, 24, 16], bones: [2], soft: 0.004, over: 0.004, aux: [1, 1, 0, 0] },
    { a: [0, 1.835, 0.0], e: [0.03, 0.02, 0.12], color: GOLD, bones: [2], soft: 0.01, over: 0.004, aux: shell },
    { a: [0, 1.3, -0.265], box: [0.145, 0.225, 0.07], round: 0.045, color: PACK, bones: [1], soft: 0.018, aux: [0.25, 0, 0, 0] },
    { a: [0, 1.51, -0.25], box: [0.1, 0.03, 0.05], round: 0.03, color: JOINT, bones: [1], soft: 0.01, aux: [0.4, 0, 0, 0] },
    { a: [0, 1.27, 0.185], box: [0.085, 0.055, 0.018], round: 0.02, color: PACK, bones: [1], soft: 0.01, over: 0.003, aux: [0.3, 0, 0, 0] },
  ];
  SIDES.forEach((s, i) => {
    const k = 3 + i * 5, x = i ? -1 : 1;
    shapes.push(
      { a: s.shoulder, b: s.elbow, r: [0.085, 0.074], color: WHITE, bones: [k, k + 1, 1], blend: 0.06, soft: 0.04, fold: 0.004, folds: 2.5, aux: cloth },
      { a: s.elbow, b: s.wrist, r: [0.074, 0.062], color: WHITE, bones: [k + 1, k], blend: 0.05, soft: 0.03, fold: 0.003, folds: 2, aux: cloth },
      { a: s.elbow, e: [0.08, 0.05, 0.08], color: JOINT, bones: [k + 1, k], blend: 0.05, soft: 0.02, over: 0.001, aux: cloth },
      { a: [x * 0.485, 1.008, 0], e: [0.066, 0.034, 0.066], color: JOINT, bones: [k + 1], soft: 0.01, over: 0.005, aux: shell },
      { a: [x * 0.535, 0.93, 0.005], e: [0.052, 0.074, 0.056], color: GLOVE, bones: [k + 1], soft: 0.02, aux: cloth },
      { a: [x * 0.505, 0.94, 0.045], b: [x * 0.5, 0.905, 0.075], r: [0.022, 0.018], color: GLOVE, bones: [k + 1], soft: 0.02, aux: cloth },
      { a: s.socket, b: s.knee, r: [0.112, 0.098], color: WHITE, bones: [k + 2, 0, k + 3], blend: 0.08, soft: 0.04, fold: 0.005, folds: 2.5, aux: cloth },
      { a: s.knee, b: [x * 0.138, 0.2, 0], r: [0.098, 0.088], color: WHITE, bones: [k + 3, k + 2], blend: 0.07, soft: 0.03, fold: 0.004, folds: 2, aux: cloth },
      { a: [s.knee[0], 0.5, 0.05], e: [0.082, 0.07, 0.066], color: JOINT, bones: [k + 3, k + 2], blend: 0.07, soft: 0.02, over: 0.002, aux: cloth },
      { a: [x * 0.14, 0.17, -0.002], b: [x * 0.14, 0.09, 0.01], r: [0.092, 0.088], color: JOINT, bones: [k + 4, k + 3], soft: 0.02, aux: cloth },
      { a: [x * 0.14, 0.075, 0.055], e: [0.085, 0.068, 0.165], color: JOINT, bones: [k + 4], soft: 0.04, aux: cloth },
      { a: [x * 0.14, 0.018, 0.05], e: [0.093, 0.026, 0.178], color: SOLE, bones: [k + 4], soft: 0.01, over: 0.004, aux: cloth },
    );
  });
  // One band, on one arm: enough to know the suit by.
  const [s] = SIDES, at = (t) => [0, 1, 2].map((q) => lerp(s.shoulder[q], s.elbow[q], t));
  shapes.push({ a: at(0.42), b: at(0.6), r: [0.0835, 0.0825], color: GOLD, bones: [3], soft: 0.004, over: 0.003, aux: cloth });
  wrap(b, shapes, BIND, [[-0.62, -0.03, -0.4], [0.62, 1.88, 0.27]], 0.018);
  b.bone = STAFF; // goes with the flag when that is planted
  b.paint([190, 192, 198], [0.8, 0, 0, 0]).tube([[POLE.x, 1.12, -0.335], [POLE.x, 1.5, -0.335], [POLE.x, POLE.top, -0.335]], 0.0105, 7);
  b.tube([[POLE.x, POLE.top - 0.02, -0.335], [POLE.x - POLE.wide, POLE.top - 0.02, -0.335]], 0.006, 6);
  b.bone = 1;
  b.paint([255, 60, 40], [0.3, 0, 1, 0]).ball([-0.12, 1.585, -0.27], 0.02, 10);
  b.paint(JOINT, [0.3, 0, 0, 0]).tube([[-0.1, 1.2, -0.25], [-0.235, 1.2, -0.12], [-0.2, 1.24, 0.1], [-0.08, 1.27, 0.195]], 0.013, 6);
  b.bone = 0;
  return b.done();
}

const fx = vec(), fy = vec(), fz = vec();
const frame = (o, a, b, hint) => {
  norm(fy, sub(fy, b, a));
  square(fx, hint, fy, [0.3, 0.5, 0.8]);
  return basis(o, fx, fy, cross(fz, fx, fy), a);
};
const INVERSE = BIND.map(([a, b], i) => {
  const m = frame(mat(), a, b, HINT[i]), o = mat();
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 4 + r] = m[r * 4 + c];
  for (let r = 0; r < 3; r++) o[12 + r] = -(m[r * 4] * m[12] + m[r * 4 + 1] * m[13] + m[r * 4 + 2] * m[14]);
  return o;
});

const bv = vec(), bn = vec();
/** Where the middle joint goes. An end out of reach is pulled in. */
function bend(mid, a, b, l1, l2, pole) {
  sub(bv, b, a);
  const l = len(bv), d = clamp(l, 0.12, (l1 + l2) * 0.998);
  norm(bv, bv);
  mad(b, a, bv, d);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  square(bn, pole, bv, [0.1, 0.9, 0.4]);
  return mad(mid, mad(mid, a, bv, x), bn, Math.sqrt(Math.max(0, l1 * l1 - x * x)));
}

// The numbers of a pose. Hands from the shoulders and feet from the hips: outward, up, ahead.
const HIGH = 0, TILT = 1, FOLD = 2, NOD = 3, LOOK = 4, LX = 5, RX = 8, LF = 11, RF = 14, DOWN = 17, COUNT = 18;

export class Suit {
  constructor() {
    this.bones = new Float32Array(16 * BONES);
    this.list = Array.from({ length: BONES }, (_, i) => this.bones.subarray(i * 16, i * 16 + 16));
    this.now = new Float32Array(COUNT);
    this.want = new Float32Array(COUNT);
    this.pole = mat(); // the frame of the flag on the back, from the traveller's place
    this.swing = 0;
    this.speed = 0;
    this.time = 0;
    this.reach = 0; // 0..1: a hand held out to something far away
    this.lamp = 0;
    this.aim(null);
    this.now.set(this.want);
    this.v = Array.from({ length: 24 }, vec);
    this.m = mat();
  }

  hand(at, out, high, ahead) {
    this.want[at] = out;
    this.want[at + 1] = high;
    this.want[at + 2] = ahead;
  }

  /** What this moment asks of the body; returns how quickly it should get there. */
  aim(j) {
    const w = this.want, t = this.time;
    const s = (a, b = 0) => Math.sin(t * a + b);
    if (!j || j.mode === 'drift') {
      const p = j ? j.thrust : 0, q = this.reach * (1 - p);
      w[HIGH] = 0.95;
      w[TILT] = 0.1 + 0.05 * s(0.31) + 0.28 * p;
      w[FOLD] = 0.12 + 0.03 * s(0.43, 1) - 0.1 * p;
      w[NOD] = -0.1 + 0.05 * s(0.23) - 0.25 * p;
      w[LOOK] = 0.16 * s(0.17) * (1 - p);
      this.hand(LX, lerp(0.2 + 0.03 * s(0.37), 0.16, p), lerp(-0.2 + 0.05 * s(0.29, 2), -0.42, p), lerp(0.3 + 0.03 * s(0.4), -0.05, p));
      this.hand(RX, lerp(lerp(0.22 + 0.03 * s(0.33, 1), 0.16, p), 0.0, q), lerp(lerp(-0.15 + 0.05 * s(0.27, 4), -0.42, p), 0.16, q), lerp(lerp(0.28 + 0.03 * s(0.35, 3), -0.05, p), 0.5, q));
      this.hand(LF, 0.05, lerp(-0.6 + 0.03 * s(0.3, 1), -0.72, p), lerp(0.1 + 0.04 * s(0.26), -0.22, p));
      this.hand(RF, 0.06, lerp(-0.66 + 0.03 * s(0.28, 3), -0.74, p), lerp(-0.12 + 0.04 * s(0.24, 2), -0.3, p));
      w[DOWN] = 0;
      return 1.5;
    }
    if (j.mode === 'fall') {
      const near = smooth(120, 6, j.alt);
      w[HIGH] = 0.93;
      w[TILT] = 0.05 * near;
      w[FOLD] = 0.12;
      w[NOD] = 0.35;
      w[LOOK] = 0.1 * s(0.4);
      this.hand(LX, 0.36, 0.0 + 0.05 * s(0.9), 0.1);
      this.hand(RX, 0.36, 0.02 + 0.05 * s(0.8, 2), 0.1);
      this.hand(LF, 0.07, lerp(-0.62, -0.74, near), lerp(0.02, 0.14, near));
      this.hand(RF, 0.08, lerp(-0.66, -0.7, near), lerp(-0.14, 0.02, near));
      w[DOWN] = 0;
      return 1.8;
    }
    if (j.mode === 'launch') {
      const k = smooth(3, 9, j.since);
      w[HIGH] = 0.95;
      w[TILT] = 0.1 * k;
      w[FOLD] = lerp(-0.08, 0.12, k);
      w[NOD] = lerp(-0.45, 0.2, k);
      w[LOOK] = 0;
      this.hand(LX, lerp(0.1, 0.24, k), lerp(-0.42, -0.2, k), lerp(-0.08, 0.28, k));
      this.hand(RX, lerp(0.04, 0.24, k), lerp(0.46, -0.16, k), lerp(0.1, 0.26, k));
      this.hand(LF, 0.02, lerp(-0.78, -0.62, k), lerp(-0.04, 0.08, k));
      this.hand(RF, 0.02, lerp(-0.72, -0.66, k), lerp(-0.14, -0.12, k));
      w[DOWN] = 0;
      return j.since < 1 ? 7 : 1.6;
    }
    const speed = len(j.vel), run = clamp(speed / 4);
    if (j.air) {
      // One bound: push off, hang, and reach for the ground with the other foot.
      const rise = dot(j.vel, j.up), g = gravity(j.r), left = j.mark.on ? j.mark.t : 1;
      const k = clamp(1 - left / Math.max(0.4, left + 2 * Math.max(0, -rise / g) + 0.5));
      const ahead = j.strides % 2 ? LF : RF, behind = j.strides % 2 ? RF : LF;
      const come = smooth(0.55, 0.05, left), big = 0.65 + 0.35 * j.flow;
      w[HIGH] = 0.94;
      w[TILT] = 0.2 * run - 0.12 * come;
      w[FOLD] = 0.1 + 0.08 * run;
      w[NOD] = -0.1;
      w[LOOK] = 0;
      this.hand(ahead, 0.04, lerp(-0.5, -0.75, Math.max(come, 1 - run)), lerp(0.34 * big, 0.2, come) * run + 0.03);
      this.hand(behind, 0.04, lerp(-0.62, -0.7, come), lerp(-0.42 * big, -0.1, come) * run - 0.05);
      const l = ahead === LF ? -1 : 1, wide = 0.2 + 0.12 * j.flow;
      this.hand(LX, wide, -0.2 + 0.1 * k, 0.1 + 0.3 * l * run * (1 - come));
      this.hand(RX, wide, -0.2 + 0.1 * k, 0.1 - 0.3 * l * run * (1 - come));
      w[DOWN] = 0;
      return 5;
    }
    const q = j.squat, c = j.charge;
    w[HIGH] = 0.92 - 0.36 * q + 0.004 * s(1.4);
    w[TILT] = 0.06 + 0.42 * q;
    w[FOLD] = 0.05 + 0.3 * q;
    w[NOD] = -0.1 - 0.5 * q * c;
    w[LOOK] = 0.22 * s(0.21) * (1 - q) * (1 - run);
    this.hand(LX, 0.13 + 0.08 * q, -0.45 + 0.1 * q, lerp(0.06, -0.3, Math.max(c, q * 0.4)));
    this.hand(RX, 0.13 + 0.08 * q, -0.45 + 0.1 * q, lerp(0.05, -0.3, Math.max(c, q * 0.4)));
    this.hand(LF, 0.06, -0.8, 0.07);
    this.hand(RF, 0.07, -0.8, -0.05);
    w[DOWN] = 1;
    return 10;
  }

  /** at: the traveller. up: away from the Moon. Everything comes out measured from the boots' place. */
  pose(j, dt) {
    this.time += dt;
    const k = ease(this.aim(j), dt), n = this.now, fast = ease(22, dt);
    for (let i = 0; i < COUNT; i++) n[i] += (this.want[i] - n[i]) * (i === DOWN ? fast : k);
    if (j.mode === 'moon' && !j.air) n[HIGH] += (this.want[HIGH] - n[HIGH]) * fast;

    const [f, u, r, away, hip, waist, spine, neck, gaze, crown, side, a, b, c, d, e, pole, tmp, ahead, knee] = this.v;
    norm(away, j.pos);
    copy(ahead, j.fwd);
    // The whole body leans about the hips.
    const lean = n[TILT];
    mad(f, scale(f, ahead, Math.cos(lean)), j.up, -Math.sin(lean));
    mad(u, scale(u, j.up, Math.cos(lean)), ahead, Math.sin(lean));
    cross(r, f, u);
    scale(side, r, -1); // the left
    scale(hip, away, n[HIGH]);
    mad(waist, hip, u, 0.18);
    mad(spine, scale(spine, u, Math.cos(n[FOLD])), f, Math.sin(n[FOLD]));
    mad(neck, waist, spine, 0.38);
    mad(gaze, scale(gaze, f, Math.cos(n[LOOK])), side, Math.sin(n[LOOK]));
    mad(tmp, scale(tmp, spine, Math.cos(n[NOD])), gaze, Math.sin(n[NOD]));
    mad(crown, mad(crown, neck, spine, 0.02), tmp, 0.3);

    this.put(0, hip, waist, side);
    this.put(1, waist, neck, side);
    square(a, side, tmp);
    mad(a, scale(a, side, Math.cos(n[LOOK])), f, -Math.sin(n[LOOK]));
    this.put(2, mad(b, neck, spine, 0.02), crown, a);

    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1, o = 3 + i * 5, hx = i ? RX : LX, fx0 = i ? RF : LF;
      mad(a, mad(a, neck, spine, -0.05), side, s * 0.205); // shoulder
      mad(b, a, side, s * n[hx]);
      mad(b, b, u, n[hx + 1]);
      mad(b, b, f, n[hx + 2]);
      mad(pole, scale(pole, u, -0.8), side, s * 0.6);
      mad(pole, pole, f, -0.7);
      bend(c, a, b, UPPER, FORE, pole);
      this.put(o, a, c, f);
      this.put(o + 1, c, b, f);

      mad(a, mad(a, hip, u, -0.02), side, s * 0.1); // socket
      // In the air the foot hangs from the hip; on the ground it stays where it stands.
      mad(b, a, side, s * n[fx0]);
      mad(b, b, u, n[fx0 + 1]);
      mad(b, b, f, n[fx0 + 2]);
      scale(d, side, s * (0.1 + n[fx0]));
      mad(d, d, away, 0.13);
      mad(d, d, ahead, n[fx0 + 2]);
      set(b, lerp(b[0], d[0], n[DOWN]), lerp(b[1], d[1], n[DOWN]), lerp(b[2], d[2], n[DOWN]));
      mad(pole, f, side, s * 0.18);
      bend(knee, a, b, THIGH, SHIN, pole);
      this.put(o + 2, a, knee, f);
      this.put(o + 3, knee, b, f);
      // The sole is level on the ground and hangs a little in the air.
      const hang = lerp(0.5, 0.05, Math.max(n[DOWN], j.mode === 'fall' ? smooth(60, 5, j.alt) : 0));
      sub(e, b, knee);
      norm(e, e);
      square(e, ahead, e, f);
      mad(tmp, scale(tmp, e, lerp(1, 0, n[DOWN])), ahead, n[DOWN]);
      mad(tmp, tmp, away, -hang * 0.5 - 0.33 * n[DOWN]);
      mad(e, b, norm(tmp, tmp), 0.18);
      this.put(o + 4, b, e, side);
    }

    // The flag: no wind, only what the body does to it, and little to stop it once it moves.
    const turn = j.spin[0], push = clamp(dot(j.vel, side) * 0.08, -1, 1);
    this.speed += (-this.swing * 11 - this.speed * 0.8 + (turn * 5 + push + Math.sin(this.time * 0.5) * 0.12) * 1.5) * Math.min(dt, 0.05);
    this.swing = clamp(this.swing + this.speed * Math.min(dt, 0.05), -1.2, 1.2);
    const m = this.list[1];
    for (let q = 0; q < 3; q++) {
      a[q] = -m[q];
      b[q] = m[4 + q];
      c[q] = -m[8 + q];
      d[q] = m[q] * POLE.x + m[4 + q] * (POLE.top - 0.02 - POLE.high / 2) + m[8 + q] * -0.335 + m[12 + q];
    }
    basis(this.pole, a, b, c, d);
    if (j.flag.planted) this.list[STAFF].fill(0);
    else this.list[STAFF].set(m);
    // Three seconds of dark, one short light.
    const beat = this.time % 3.2;
    this.lamp = beat < 0.5 ? Math.sin((beat / 0.5) * Math.PI) : 0;
  }

  put(i, a, b, hint) {
    multiply(this.list[i], frame(this.m, a, b, hint), INVERSE[i]);
  }

  jolt(k) {
    this.speed += k;
  }
}
