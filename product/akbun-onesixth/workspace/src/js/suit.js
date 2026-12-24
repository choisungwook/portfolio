// The traveller's suit: one skin made at the start, and its bones set anew every frame. A pose is a
// row of numbers. Each state only says which numbers it wants, and all of them are eased, so no state can
// make a limb jump.

import { cross, clamp, dot, ease, len, lerp, mad, mat, multiply, norm, basis, scale, set, smooth, square, sub, vec, copy } from './math.js';
import { toSphere } from './ground.js';
import { AHEAD, ASIDE, GRAB, LET_GO, STRIKE, TAKE } from './journey.js';
import { COUNT, DOWN, FOLD, HIGH, LF, LOOK, LX, NOD, RF, RX, TILT, moment } from './poses.js';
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
const DEEP = 0.3; // how far the flag goes into the ground
const FOOT = 1.12, BEHIND = -0.335; // the staff on the back: its lower end, and how far behind
const LONG = (2.1 + DEEP) / (2.64 - FOOT); // drawn out to its full length in the hands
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

const mix3 = (o, a, k) => set(o, lerp(o[0], a[0], k), lerp(o[1], a[1], k), lerp(o[2], a[2], k));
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
    moment(this.want, null, 0, 0);
    this.staff = { base: vec(), axis: vec(), side: vec(), long: 1 }; // the flag's staff, on the back or in the hands
    this.grip = [vec(), vec()];
    this.held = [0, 0]; // how firmly each hand holds it
    this.now.set(this.want);
    this.v = Array.from({ length: 24 }, vec);
    this.w = Array.from({ length: 4 }, vec);
    this.m = mat();
  }

  /** at: the traveller. up: away from the Moon. Everything comes out measured from the boots' place. */
  pose(j, dt) {
    this.time += dt;
    const rate = moment(this.want, j, this.time, this.reach), n = this.now, fast = ease(22, dt), loose = j.mode === 'moon' ? 1 : 0.72;
    // Where nothing is stood on, the trunk goes first, and arms and legs come after it.
    const k = ease(rate, dt), arms = ease(rate * loose, dt), legs = ease(rate * loose * loose, dt);
    for (let i = 0; i < COUNT; i++) n[i] += (this.want[i] - n[i]) * (i === DOWN ? fast : i < LX ? k : i < LF ? arms : legs);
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

    this.carry(j, dt, side);
    for (let i = 0; i < 2; i++) {
      const s = i ? -1 : 1, o = 3 + i * 5, hx = i ? RX : LX, fx0 = i ? RF : LF;
      mad(a, mad(a, neck, spine, -0.05), side, s * 0.205); // shoulder
      mad(b, a, side, s * n[hx]);
      mad(b, b, u, n[hx + 1]);
      mad(b, b, f, n[hx + 2]);
      mad(b, b, sub(tmp, this.grip[i], b), this.held[i]);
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
    this.hang(j);
    // Three seconds of dark, one short light.
    const beat = this.time % 3.2;
    this.lamp = beat < 0.5 ? Math.sin((beat / 0.5) * Math.PI) : 0;
  }

  /** Where the staff is: on the back, in the hands, or on the way between, and where the hands take hold of it. */
  carry(j, dt, left) {
    const m = this.list[1], { base, axis, side } = this.staff, w = j.work, [a, b, c] = this.w;
    for (let q = 0; q < 3; q++) {
      base[q] = m[q] * POLE.x + m[4 + q] * FOOT + m[8 + q] * BEHIND + m[12 + q];
      axis[q] = m[4 + q];
      side[q] = m[q];
    }
    this.staff.long = 1;
    // Seconds as if it were being planted; taken back, the same way runs in reverse.
    const t = !w ? -1 : w.take ? STRIKE * (1 - clamp((w.t - GRAB) / (TAKE - GRAB))) : w.t, closing = w?.take ? smooth(0, GRAB, w.t) : 1;
    for (let i = 0; i < 2; i++) {
      const on = !w ? 0 : i ? smooth(0.42, 0.62, t) : smooth(0.12, 0.3, t), off = w && !w.take ? smooth(LET_GO, LET_GO + 0.25, t) : 0;
      this.held[i] += (on * (1 - off) * closing - this.held[i]) * ease(w && !(w.take && w.t < GRAB) ? 40 : 9, dt);
    }
    const stuck = w && j.flag.planted;
    let lower = stuck ? 0.86 : 0.76; // the lower hand slides up a little on the way down
    if (w && !stuck) {
      // Straight above the place it is meant for, high up and then down in one stroke.
      const out = smooth(0.26, 0.66, t), down = clamp((t - (STRIKE - 0.13)) / 0.13) ** 2, tip = lerp(0.82 + 0.13 * smooth(0.7, STRIKE - 0.16, t), -DEEP, down);
      lower = lerp(0.76, 0.86, down);
      norm(b, j.pos);
      cross(c, b, j.head);
      mad(a, scale(a, j.head, lerp(0.2, AHEAD, down)), c, ASIDE);
      mad(a, a, b, tip);
      if (w.take) mix3(a, this.planted(j, this.w[3]), down); // it may stand a step away
      mix3(base, a, out);
      norm(axis, mix3(axis, mad(b, b, j.head, -0.14 * smooth(0.5, 0.8, t) * (1 - down)), out));
      square(side, mix3(side, left, out), axis);
      this.staff.long = lerp(1, LONG, out);
    }
    const from = stuck ? this.planted(j, a) : base, way = stuck ? norm(b, j.pos) : axis;
    mad(this.grip[0], from, way, 0.98);
    mad(this.grip[1], from, way, lower);
  }
  /** The foot of the staff in the ground, from the traveller's place. */
  planted(j, o) {
    const r = len(j.pos);
    toSphere(o, j.flag.u, j.flag.v, r);
    return mad(o, sub(o, o, j.pos), j.pos, -DEEP / r);
  }
  /** Hangs the staff's mesh and the cloth on it. */
  hang(j) {
    const { base, axis, side, long } = this.staff, m = this.list[STAFF], z = cross(this.w[0], side, axis), p = this.pole;
    if (j.flag.planted) return m.fill(0);
    for (let q = 0; q < 3; q++) {
      m[q] = side[q];
      m[4 + q] = axis[q] * long;
      m[8 + q] = z[q];
      m[12 + q] = base[q] - side[q] * POLE.x - axis[q] * long * FOOT - z[q] * BEHIND;
      p[q] = -side[q];
      p[4 + q] = axis[q];
      p[8 + q] = -z[q];
      p[12 + q] = base[q] + axis[q] * ((POLE.top - 0.02 - FOOT) * long - POLE.high / 2);
    }
    m[3] = m[7] = m[11] = p[3] = p[7] = p[11] = 0;
    m[15] = p[15] = 1;
  }

  put(i, a, b, hint) {
    multiply(this.list[i], frame(this.m, a, b, hint), INVERSE[i]);
  }

  jolt(k) {
    this.speed += k;
  }
}
