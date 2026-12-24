// The rider: a body made once, then posed anew every frame from where the board is.

import { add, basis, clamp, cross, dot, ease, len, lerp, mad, mix3, mul, multiply, norm, reject, rigidInverse, smooth, sub } from './math.js';
import { VERTEX_BYTES } from './gl.js';
import { Builder, hex, skin } from './meshes.js';
import { Bounce, Spring } from './spring.js';
import { GRABS } from './tricks.js';

// The pose the body is modelled in: facing +z, the left foot toward +x, which is the way we go. Arms and
// legs stand well apart: modelled close together, the cloth between them would stretch like a web.
const J = {
  hip: [0, 0.93, 0], waist: [0, 1.1, 0], neck: [0, 1.4, 0], crown: [0, 1.66, 0.01],
};
const SIDE = [1, -1].map((s) => ({
  shoulder: [s * 0.165, 1.345, 0], elbow: [s * 0.41, 1.25, 0], wrist: [s * 0.63, 1.158, 0], hand: [s * 0.702, 1.128, 0],
  socket: [s * 0.085, 0.92, 0], knee: [s * 0.19, 0.513, 0.015], ankle: [s * 0.265, 0.1, 0], toe: [s * 0.265, 0.04, 0.16],
}));
const UPPER = len(sub(SIDE[0].elbow, SIDE[0].shoulder));
const FORE = len(sub(SIDE[0].wrist, SIDE[0].elbow));
const THIGH = len(sub(SIDE[0].knee, SIDE[0].socket));
const SHIN = len(sub(SIDE[0].ankle, SIDE[0].knee));

// 0 hips, 1 chest, 2 head, then arm, forearm, thigh, shin, foot of the left (3..7) and right (8..12) side,
// 13 the board, 14 the fluke.
const BIND = [
  [J.hip, J.waist], [J.waist, J.neck], [J.neck, J.crown],
  ...SIDE.flatMap((s) => [[s.shoulder, s.elbow], [s.elbow, s.hand], [s.socket, s.knee], [s.knee, s.ankle], [s.ankle, s.toe]]),
  [[0, 9, 0], [0, 9.1, 0]], // the board, which has a mesh of its own
  [[0, 1.82, -0.3], [0, 1.82, -0.6]], // the fluke, modelled lying flat and held up by the pose
];

// For hanging the skin only: the hips reach down between the legs, so that the cloth there stays when the thighs swing.
const HANG = [[[0, 0.75, -0.02], J.waist], ...BIND.slice(1)];

const BACK = 0x6f8a9e, BELLY = 0xf6f3ea, DEEP = 0x46607a, DOT = 0x14181d, CORAL = 0xff6b4a, SKIN = 0xd9a07c, LENS = 0x2fc6b4;

const cloth = [0, 0, 0.04, 0.12];

/** The hood is a whole little whale lying on the head: a plump bean, white below, with a broad fluke held up behind. */
function hoodMesh() {
  const shapes = [
    { a: [0, 1.79, -0.05], e: [0.262, 0.205, 0.33], color: BACK, bones: [2], soft: 0.05, aux: cloth },
    { a: [0, 1.6, -0.08], e: [0.195, 0.17, 0.165], color: BACK, bones: [2], soft: 0.08, aux: cloth },
    // The body runs out into the tail without a neck in it.
    { a: [0, 1.8, -0.2], b: [0, 1.82, -0.52], r: [0.17, 0.066], color: BACK, bones: [2, 14], blend: 0.16, soft: 0.08, aux: cloth },
    ...[1, -1].flatMap((s) => [
      { a: [s * 0.09, 1.825, -0.585], e: [0.115, 0.034, 0.082], color: BACK, bones: [14], soft: 0.05, aux: cloth },
      { a: [s * 0.2, 1.84, -0.635], e: [0.108, 0.026, 0.066], color: BACK, bones: [14], soft: 0.05, aux: cloth },
      { a: [s * 0.265, 1.7, -0.03], e: [0.055, 0.032, 0.062], color: BACK, bones: [2], soft: 0.03, aux: cloth },
      { a: [s * 0.315, 1.665, -0.05], e: [0.045, 0.026, 0.05], color: BACK, bones: [2], soft: 0.05, aux: cloth },
    ]),
  ];
  // White below, seen from the front and the sides. The line is drawn soft, or the grid would show in it.
  const back = hex(BACK), belly = hex(BELLY);
  const pattern = (p, s) => {
    if (s.bones[0] !== 2 || s.e?.[0] < 0.1) return null;
    const w = smooth(1.728, 1.7, p[1]) * smooth(1.585, 1.61, p[1]) * smooth(-0.3, -0.16, p[2]);
    return [...mix3(back, belly, w).map(Math.round), 0];
  };
  return skin(shapes, BIND, [[-0.38, 1.38, -0.76], [0.38, 2.04, 0.32]], 0.0138, pattern);
}

/** Two skins on the same bones, drawn as one. */
function joined(a, b) {
  const vertices = new Uint8Array(a.vertices.length + b.vertices.length);
  vertices.set(a.vertices);
  vertices.set(b.vertices, a.vertices.length);
  const indices = new a.indices.constructor(a.indices.length + b.indices.length);
  indices.set(a.indices);
  indices.set(b.indices.map((i) => i + a.vertices.length / VERTEX_BYTES), a.indices.length);
  return { vertices, indices };
}

/** Somebody in a whale suit: white in front, fins for hands, and a whale for a hood. Nothing sticks out below the head. */
export function riderMesh() {
  const shapes = [
    { a: [0, 1.0, 0.02], e: [0.272, 0.235, 0.232], color: BACK, bones: [0, 1, 5, 10], blend: 0.14, soft: 0.08, aux: cloth },
    { a: [0, 1.225, 0.01], e: [0.25, 0.205, 0.195], color: BACK, bones: [1, 0], blend: 0.14, soft: 0.08, aux: cloth },
    { a: [0, 1.38, 0], b: [0, 1.48, 0.0], r: [0.13, 0.13], color: BACK, bones: [1, 2], soft: 0.06, aux: cloth },
    // The head, for the hood to sit on, and a white collar under the face.
    { a: [0, 1.57, -0.05], e: [0.17, 0.15, 0.145], color: BACK, bones: [2], soft: 0.04, aux: cloth },
    { a: [0, 1.468, 0.055], e: [0.15, 0.046, 0.115], color: BELLY, bones: [2], soft: 0.03, over: 0.004, aux: cloth },
    { a: [0, 1.572, 0.062], e: [0.138, 0.1, 0.1], color: SKIN, bones: [2], soft: 0.012 },
  ];
  SIDE.forEach((s, i) => {
    const k = 3 + i * 5;
    const w = i ? -1 : 1;
    shapes.push(
      { a: s.shoulder, b: s.elbow, r: [0.092, 0.078], color: BACK, bones: [k, k + 1, 1], blend: 0.05, soft: 0.045, aux: cloth },
      { a: s.elbow, b: s.wrist, r: [0.078, 0.066], color: BACK, bones: [k + 1, k], blend: 0.05, soft: 0.035, aux: cloth },
      { a: s.hand, e: [0.062, 0.078, 0.045], color: DEEP, bones: [k + 1], soft: 0.02, aux: cloth },
      { a: [s.hand[0] + w * 0.02, s.hand[1] - 0.07, 0], e: [0.034, 0.05, 0.028], color: DEEP, bones: [k + 1], soft: 0.03, aux: cloth },
      { a: s.socket, b: s.knee, r: [0.128, 0.114], color: BACK, bones: [k + 2, 0, k + 3], blend: 0.14, soft: 0.05, aux: cloth },
      { a: s.knee, b: [s.ankle[0], 0.16, 0], r: [0.112, 0.114], color: BACK, bones: [k + 3, k + 2], blend: 0.06, soft: 0.035, aux: cloth },
      { a: [s.ankle[0], 0.1, 0], b: [s.ankle[0], 0.05, 0.02], r: [0.068, 0.064], color: CORAL, bones: [k + 4], soft: 0.02 },
      { a: [s.ankle[0], 0.045, 0.05], e: [0.058, 0.05, 0.125], color: CORAL, bones: [k + 4], soft: 0.03 },
      { a: [s.ankle[0], 0.008, 0.045], e: [0.062, 0.016, 0.135], color: BELLY, bones: [k + 4], soft: 0.008 },
    );
  });
  // The belly is white, with the grooves of a whale along it.
  const pattern = (p, s) => {
    if (s.color !== BACK || s.bones[0] > 1 || p[1] > 1.42) return null;
    const edge = 0.03 + 0.05 * smooth(1.05, 1.38, p[1]) + (Math.abs(p[0]) / 0.24) ** 2 * 0.05;
    if (p[2] < edge) return null;
    const groove = Math.abs(((p[0] / 0.044 + 50.5) % 1) - 0.5);
    return groove < 0.17 && p[1] < 1.34 ? [196, 200, 201, 0] : [246, 243, 234, 0];
  };
  return joined(skin(shapes, HANG, [[-0.82, -0.03, -0.3], [0.82, 1.76, 0.29]], 0.0138, pattern), hoodMesh());
}

/** What must be sharp and would blur in a skin: eyes, goggles, the line of the mouth. All of it on the head. */
export function trimMesh() {
  const b = new Builder();
  const ball = (x, y, z, r) => b.ball(x, y, z, r, 1.15, 14);
  for (const s of [1, -1]) {
    b.paint(DOT, { gloss: 1 });
    ball(s * 0.196, 1.79, 0.145, 0.031);
    b.paint(0xffffff, { gloss: 0.3 });
    ball(s * 0.206, 1.803, 0.168, 0.0085);
  }
  // Goggles: a bowed glass in a frame, and the strap that goes under the hood.
  const bow = (u, v, out) => {
    const a = u * 1.12;
    return [Math.sin(a) * (0.112 + out), 1.594 + v, 0.052 + Math.cos(a) * (0.12 + out)];
  };
  const pane = (wide, high, out, color, gloss) => {
    b.paint(color, { gloss });
    const N = 16, M = 6;
    const id = [];
    for (let j = 0; j <= M; j++)
      for (let i = 0; i <= N; i++) {
        const u = (i / N) * 2 - 1, v = (j / M) * 2 - 1;
        const round = Math.sqrt(Math.max(0, 1 - Math.abs(u) ** 5)); // the corners are cut round
        const p = bow(u * wide, v * high * round, out * (1 - 0.5 * v * v));
        id.push(b.vert(p, norm([p[0], v * 0.02, p[2] - 0.052])));
      }
    for (let j = 0; j < M; j++)
      for (let i = 0; i < N; i++) {
        const k = j * (N + 1) + i;
        b.tri(id[k], id[k + 1], id[k + N + 2]);
        b.tri(id[k], id[k + N + 2], id[k + N + 1]);
      }
  };
  pane(0.93, 0.043, 0.008, DOT, 0.3);
  pane(0.84, 0.034, 0.016, LENS, 1);
  b.paint(0xc98f6c);
  b.ball(0, 1.545, 0.172, 0.014, 1.1, 10);
  // The whale smiles where its white begins.
  b.paint(DEEP);
  const smile = Array.from({ length: 15 }, (_, i) => {
    const a = (i / 14 - 0.5) * 2.5;
    return [Math.sin(a) * 0.243, 1.712 + 0.03 * Math.abs(i / 7 - 1) ** 3, -0.05 + Math.cos(a) * 0.306];
  });
  b.tube(smile, 0.0055, 6);
  return b.done();
}

const frame = (a, b, hint) => {
  const y = norm(sub(b, a));
  const x = norm(reject(hint, y));
  return basis(x, y, cross(x, y), a);
};
const HINT = [
  [1, 0, 0], [1, 0, 0], [1, 0, 0],
  ...[0, 1].flatMap(() => [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1], [1, 0, 0]]),
  [1, 0, 0], [1, 0, 0],
];
const INVERSE = BIND.map(([a, b], i) => rigidInverse(frame(a, b, HINT[i])));

/** Where the middle joint goes when the ends are given. */
function bend(a, b, l1, l2, pole) {
  const v = sub(b, a);
  const d = clamp(len(v), 0.05, (l1 + l2) * 0.999);
  const t = norm(v);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  return mad(mad(a, t, x), norm(reject(pole, t)), h);
}

export class Rider {
  constructor() {
    this.bones = Array.from({ length: 16 }, () => new Float32Array(16));
    this.flat = new Float32Array(16 * 16);
    this.k = { crouch: 0.2, lean: 0, air: 0, arms: 0, stand: 1, sit: 0, load: 1 };
    this.hold = Object.fromEntries(Object.keys(GRABS).map((g) => [g, new Spring(0)]));
    this.wag = [new Bounce(130, 7), new Bounce(150, 8)]; // the fluke: up and down, and sideways
    this.hands = [[0, 0, 0], [0, 0, 0]];
    this.hip = [0, 0, 0];
    this.bob = 0;
    this.bobV = 0;
    this.time = 0;
    this.lastVel = [0, 0, 0];
  }

  /** Land: the legs take the weight. */
  thump(v) {
    this.bobV -= clamp(v * 0.22, 0, 2);
  }

  /**
   * at: { pos, up, forward, vel, lean, crouch, air, load, grab, wobble, stand, sit, cheer }
   * stand: 1 at the top, looking out; sit: 1 on the lift.
   */
  pose(at, dt) {
    this.time += dt;
    const t = this.time;
    const k = this.k;
    const go = (name, to, rate) => (k[name] += (to - k[name]) * ease(rate, dt));
    go('crouch', at.crouch, 12);
    go('lean', at.lean, 10);
    go('air', at.air, 9);
    go('stand', at.stand ?? 0, 2.6);
    go('sit', at.sit ?? 0, 30);
    go('arms', at.cheer ?? 0, 5);
    go('load', at.load ?? 1, 14);
    // Holds on the board: how much of each, and what they do to it all together.
    const mix = { all: 0, pitch: 0, roll: 0, back: 0, over: 0, fold: 0, tuck: 0 };
    for (const g in GRABS) {
      const w = this.hold[g].to(at.grab === g ? 1 : 0, at.air ? 13 : 22, dt);
      mix.all += w;
      for (const p of ['pitch', 'roll', 'back', 'over', 'fold', 'tuck']) mix[p] += w * GRABS[g][p];
    }
    const hold = clamp(mix.all);
    this.bobV += (-this.bob * 120 - this.bobV * 13) * dt;
    this.bob = clamp(this.bob + this.bobV * dt, -0.3, 0.12);
    const speed = len(at.vel);
    const shake = at.wobble ?? 0;

    // The board, on edge as far as the turn asks.
    const roll = k.lean * 0.62 * (1 - k.air) * clamp(speed / 7) + shake * Math.sin(t * 17) * 0.12 + mix.roll;
    const f0 = norm(at.forward);
    const right = norm(cross(f0, at.up));
    const n = norm(add(mul(at.up, Math.cos(roll)), mul(right, Math.sin(roll))));
    const f = norm(reject(f0, n));
    const toe = cross(f, n);
    const ground = mad(at.pos, n, 0.015 + Math.abs(Math.sin(roll)) * 0.1 * (1 - hold));

    // The body leans further than the board does.
    const tilt = k.lean * 0.78 * (1 - k.air) * clamp(speed / 9);
    const plumb = norm(mix3(at.up, [0, 1, 0], 0.55));
    const up = norm(add(mul(plumb, Math.cos(tilt)), mul(right, Math.sin(tilt))));
    const breath = Math.sin(t * 1.7) * 0.004;
    const ride = 1 - k.stand;
    const crouch = clamp(k.crouch * 0.75 + (0.16 + 0.22 * clamp(speed / 20)) * ride + k.air * 0.25 + Math.abs(k.lean) * 0.12 * ride);
    const tall = lerp(0.955, 0.52, crouch) + this.bob * 0.7 + breath - clamp(k.load - 1, 0, 2) * 0.055 * ride;
    const chop = ride * clamp(speed / 30) * (1 - k.air) * Math.sin(t * 23) * 0.006;
    const back = -0.05 * crouch - 0.12 * crouch * crouch;
    const toeward = k.lean * 0.05 + back;
    let hip = add(mad(mad(ground, up, tall + chop), toe, toeward), mul(f, 0.02 * ride + k.stand * 0.03 * Math.sin(t * 0.5)));

    // For a hold the knees pull the board up to the hands; the rider stays on the same arc.
    const nose = norm(mad(mul(f, Math.cos(mix.pitch)), n, Math.sin(mix.pitch)));
    const deck = cross(toe, nose);
    const board = mad(mad(ground, up, hold * Math.max(0, tall - mix.tuck / (mix.all || 1))), toe, -mix.back);
    this.bones[13].set(basis(nose, deck, toe, board));
    const feet = [0.255, -0.255].map((x) => mad(board, nose, x));
    if (k.sit > 0.5) hip = mad(mad(at.pos, at.up, 0.12), toe, -0.05);

    // The chest: bent over the knees, and turned to look where we go.
    const twist = 0.55 * ride * (1 - k.sit) * (1 - hold * 0.85) + k.stand * 0.5 + 0.12 * Math.sin(t * 0.7) * k.stand;
    const chestFwd = norm(add(mul(toe, Math.cos(twist)), mul(f, Math.sin(twist))));
    const fold = lerp((0.16 + crouch * 0.72) * ride + 0.03, mix.fold / (mix.all || 1), hold);
    const spine = norm(add(add(mul(up, Math.cos(fold)), mul(chestFwd, Math.sin(fold))), add(mul(right, -tilt * 0.25), mul(f, mix.over))));
    const waist = mad(hip, norm(mix3(up, spine, 0.4)), 0.17);
    const neck = mad(waist, spine, 0.3);
    const across = norm(reject(sub(mul(f, 1), mul(chestFwd, dot(f, chestFwd))), spine)); // the left shoulder's way
    const turnHead = 1.0 * ride * (1 - k.sit) + k.stand * 0.42 + k.lean * 0.25 * ride + 0.2 * Math.sin(t * 0.43) * k.stand;
    const gaze = norm(add(mul(toe, Math.cos(turnHead)), mul(f, Math.sin(turnHead))));
    const headUp = norm(add(mul(up, 0.9), mul(gaze, 0.12 + 0.12 * ride)));
    const crown = mad(neck, headUp, 0.26);
    const headSide = cross(headUp, norm(reject(gaze, headUp)));

    const put = (i, a, b, hint) => this.bones[i].set(multiply(frame(a, b, hint), INVERSE[i]));
    const hipSide = norm(reject(f, up));
    put(0, hip, waist, hipSide);
    put(1, waist, neck, across);
    put(2, neck, crown, headSide);

    // The fluke stands up behind the head and swings against every push.
    const headFront = cross(headSide, headUp);
    const dv = sub(at.vel, this.lastVel);
    this.lastVel = [...at.vel];
    if (len(dv) < 8) {
      this.wag[0].hit(-dot(dv, headUp) * 0.9);
      this.wag[1].hit(-dot(dv, headSide) * 0.35);
    }
    const lift = 0.85 + clamp(this.wag[0].update(dt) * 2 + 0.12 * Math.sin(t * (2 + speed * 0.3)) * ride, -0.4, 0.4);
    const sway = clamp(this.wag[1].update(dt) + 0.05 * Math.sin(t * 1.3), -0.3, 0.3);
    const [root] = BIND[14];
    const stem = mad(mad(neck, headUp, root[1] - J.neck[1]), headFront, root[2]);
    put(14, stem, add(mad(mad(stem, headUp, Math.sin(lift)), headFront, -Math.cos(lift)), mul(headSide, sway)), headSide);

    const gustArm = Math.sin(t * 2.1) * 0.03 * ride + shake * Math.sin(t * 13) * 0.2;
    [0, 1].forEach((i) => {
      const s = i ? -1 : 1;
      const o = 3 + i * 5;
      const shoulder = add(mad(neck, spine, -0.055), mul(across, s * 0.165));
      // Hands: hanging, held out for balance, wide in the air, in the lap on the lift, up for joy.
      const rest = add(mad(shoulder, up, -0.45), add(mul(across, s * 0.1), mul(chestFwd, 0.06)));
      const inner = Math.max(0, k.lean * (s > 0 ? 0.6 : -0.6));
      const out = add(shoulder, add(mul(across, s * (0.34 + 0.05 * Math.abs(k.lean))), add(mul(chestFwd, 0.2 - crouch * 0.04), mul(up, -0.22 + gustArm * s - inner * 0.2 + Math.abs(k.lean) * 0.12))));
      const wide = add(shoulder, add(mul(across, s * 0.43), add(mul(up, 0.06 + 0.1 * Math.sin(t * 5 + i * 2)), mul(chestFwd, 0.08))));
      const lap = add(mad(hip, up, 0.12), add(mul(chestFwd, 0.3), mul(across, s * 0.13)));
      const high = add(shoulder, add(mul(up, 0.42), mul(across, s * 0.27)));
      let hand = mix3(rest, out, ride);
      // At the top one hand goes to the goggles now and then.
      const peek = i ? smooth(0.55, 0.85, Math.sin(t * 0.32 + 0.4)) * k.stand : 0;
      hand = mix3(hand, add(mad(neck, headUp, 0.17), add(mul(gaze, 0.13), mul(across, s * 0.08))), peek);
      hand = mix3(hand, wide, k.air);
      hand = mix3(hand, lap, k.sit);
      hand = mix3(hand, high, k.arms);
      if (hold > 0.001) {
        // One hand at the board, the other one out for balance.
        const free = add(shoulder, add(mul(across, s * 0.36), add(mul(up, 0.26), mul(chestFwd, -0.08))));
        let mine = 0;
        let edge = [0, 0, 0];
        for (const g in GRABS) {
          const { hand: h, at: q } = GRABS[g];
          const w = this.hold[g].x;
          if (h !== i || w <= 0.001) continue;
          mine += w;
          edge = mad(edge, add(add(mad(board, nose, q[0]), mul(deck, q[1])), mul(toe, q[2])), w);
        }
        hand = mix3(hand, free, clamp(hold - mine));
        if (mine > 0.001) hand = mix3(hand, mul(edge, 1 / mine), clamp(mine));
      }
      const elbow = bend(shoulder, hand, UPPER, FORE + 0.08, add(mul(up, -1), add(mul(across, s * 0.7), mul(chestFwd, -0.5))));
      const tip = mad(elbow, norm(sub(hand, elbow)), FORE + 0.08);
      this.hands[i] = tip;
      put(o, shoulder, elbow, chestFwd);
      put(o + 1, elbow, tip, chestFwd);

      const socket = add(mad(hip, up, -0.012), mul(hipSide, s * 0.085));
      let ankle = add(mad(feet[i], deck, 0.115), mul(toe, -0.02));
      let toeDir = norm(add(toe, mul(nose, s * 0.26)));
      if (k.sit > 0.5) {
        ankle = add(mad(socket, at.up, -0.44 + 0.02 * Math.sin(t * 1.3)), add(mul(toe, 0.4 + 0.05 * Math.sin(t * 1.1)), mul(hipSide, s * 0.17)));
        toeDir = norm(add(toe, mul(at.up, 0.1)));
      }
      const knee = bend(socket, ankle, THIGH, SHIN, add(mul(toe, 1), mul(f, s * 0.32)));
      put(o + 2, socket, knee, toe);
      put(o + 3, knee, ankle, toe);
      put(o + 4, ankle, mad(mad(ankle, toeDir, 0.16), deck, -0.06), hipSide);
    });
    if (k.sit > 0.5) {
      // The board hangs from the boots.
      const mid = add(mad(hip, at.up, -0.575 + 0.02 * Math.sin(t * 1.3)), mul(toe, 0.42 + 0.05 * Math.sin(t * 1.1)));
      this.bones[13].set(basis(f, at.up, toe, mid));
    }
    this.bones.forEach((m, i) => void this.flat.set(m, i * 16));

    this.origin = at.pos;
    this.hip = hip;
    this.spout = mad(neck, headUp, 0.6);
    this.mouth = mad(mad(neck, headUp, 0.13), gaze, 0.2);
    this.board = { at: board, nose, deck, toe };
    return this;
  }
}

// ---- two who live here -----------------------------------------------------

const PENGUIN = [
  [[0, 0.17, -0.22], [0, 0.19, 0.2]], [[0, 0.22, 0.24], [0, 0.3, 0.42]],
  [[0.14, 0.2, 0.1], [0.36, 0.15, -0.06]], [[-0.14, 0.2, 0.1], [-0.36, 0.15, -0.06]], [[0, 0.15, -0.27], [0, 0.17, -0.42]],
];
/** On its belly, the way a penguin goes downhill. */
export function penguinMesh() {
  const coat = 0x20262f, white = 0xf4f1e8, beak = 0xf0a02c;
  const down = [0, 0, 0.25, 0.1];
  return skin([
    { a: [0, 0.185, -0.02], e: [0.155, 0.145, 0.3], color: coat, bones: [0], soft: 0.05, aux: down },
    { a: [0, 0.13, 0.03], e: [0.135, 0.115, 0.27], color: white, bones: [0], soft: 0.03, over: -0.01, aux: down },
    { a: [0, 0.22, 0.24], b: [0, 0.29, 0.34], r: [0.105, 0.095], color: coat, bones: [1, 0], soft: 0.05, aux: down },
    { a: [0, 0.305, 0.365], e: [0.096, 0.09, 0.098], color: coat, bones: [1], soft: 0.03, aux: down },
    ...[1, -1].map((s) => ({ a: [s * 0.045, 0.285, 0.41], e: [0.045, 0.05, 0.05], color: white, bones: [1], soft: 0.02, over: 0.006, aux: down })),
    ...[1, -1].map((s) => ({ a: [s * 0.05, 0.325, 0.445], e: [0.012, 0.014, 0.01], color: 0x0c0d10, bones: [1], soft: 0.003, over: 0.012, aux: [0, 0, 1, 0] })),
    { a: [0, 0.29, 0.44], b: [0, 0.275, 0.52], r: [0.027, 0.008], color: beak, bones: [1], soft: 0.01 },
    ...[1, -1].map((s, i) => ({ a: [s * 0.25, 0.17, 0.01], e: [0.13, 0.02, 0.055], color: coat, bones: [2 + i, 0], blend: 0.04, soft: 0.03, aux: down })),
    ...[1, -1].map((s) => ({ a: [s * 0.055, 0.12, -0.33], e: [0.035, 0.016, 0.07], color: beak, bones: [4], soft: 0.015 })),
    { a: [0, 0.19, -0.31], e: [0.05, 0.02, 0.07], color: coat, bones: [0], soft: 0.03, aux: down },
  ], PENGUIN, [[-0.42, -0.02, -0.44], [0.42, 0.44, 0.56]], 0.0125);
}

const GULL_BONES = [[[0, 0, -0.1], [0, 0, 0.12]], [[0.06, 0.03, 0], [0.62, 0.03, 0]], [[-0.06, 0.03, 0], [-0.62, 0.03, 0]]];
export function gullMesh() {
  const white = 0xf3f1ec, grey = 0x9aa7b3, tip = 0x23272d;
  const shapes = [
    { a: [0, 0, -0.14], b: [0, 0, 0.1], r: [0.045, 0.068], color: white, bones: [0], soft: 0.03 },
    { a: [0, 0.03, 0.18], e: [0.052, 0.05, 0.062], color: white, bones: [0], soft: 0.03 },
    { a: [0, 0.018, 0.23], b: [0, 0.01, 0.3], r: [0.016, 0.006], color: 0xefab33, bones: [0], soft: 0.008 },
    { a: [0, 0.0, -0.24], e: [0.06, 0.012, 0.09], color: white, bones: [0], soft: 0.02 },
  ];
  for (const s of [1, -1]) {
    const k = s > 0 ? 1 : 2;
    shapes.push({ a: [s * 0.034, 0.045, 0.21], e: [0.01, 0.01, 0.008], color: 0x14100d, bones: [0], soft: 0.003, over: 0.012 });
    shapes.push({ a: [s * 0.22, 0.03, 0.02], e: [0.2, 0.014, 0.075], color: grey, bones: [k, 0], soft: 0.03, blend: 0.05 });
    shapes.push({ a: [s * 0.45, 0.03, -0.03], e: [0.15, 0.012, 0.05], color: grey, bones: [k], soft: 0.03 });
    shapes.push({ a: [s * 0.6, 0.03, -0.06], e: [0.07, 0.011, 0.028], color: tip, bones: [k], soft: 0.02 });
  }
  return skin(shapes, GULL_BONES, [[-0.72, -0.1, -0.36], [0.72, 0.15, 0.33]], 0.0145);
}

const rotX = (a, o) => {
  const c = Math.cos(a), s = Math.sin(a);
  return basis([1, 0, 0], [0, c, s], [0, -s, c], [0, o[1] - c * o[1] + s * o[2], o[2] - s * o[1] - c * o[2]]);
};
const rotZ = (a, o) => {
  const c = Math.cos(a), s = Math.sin(a);
  return basis([c, s, 0], [-s, c, 0], [0, 0, 1], [o[0] - c * o[0] + s * o[1], o[1] - s * o[0] - c * o[1], 0]);
};
export function penguinPose(flat, pos, dir, up, t, speed) {
  const z = norm(reject(dir, up));
  const go = clamp(speed / 8);
  const at = basis(cross(up, z), up, z, mad(pos, up, Math.abs(Math.sin(t * 5.3)) * 0.05 * go - 0.03));
  const body = multiply(at, rotZ(Math.sin(t * 3.1) * 0.16 * go, [0, 0.1, 0]));
  const flap = Math.sin(t * 13) * 0.32 * go;
  [
    body, multiply(body, rotX(-0.12 + Math.sin(t * 2.3) * 0.1, PENGUIN[1][0])),
    multiply(body, rotZ(0.18 + flap, PENGUIN[2][0])), multiply(body, rotZ(-0.18 - flap, PENGUIN[3][0])),
    multiply(body, rotX(Math.sin(t * 13 + 1) * 0.3 * go, PENGUIN[4][0])),
  ].forEach((m, i) => void flat.set(m, i * 16));
}
export function gullPose(flat, pos, dir, t, flap) {
  const z = norm(dir);
  const x = norm(cross([0, 1, 0], z));
  const at = basis(x, cross(z, x), z, pos);
  for (let i = 0; i < 12; i++) if (i % 4 < 3) at[i] *= 1.5;
  const a = Math.sin(t * 6) * 0.55 * flap + 0.14;
  [at, multiply(at, rotZ(a, GULL_BONES[1][0])), multiply(at, rotZ(-a, GULL_BONES[2][0]))].forEach((m, i) => void flat.set(m, i * 16));
}
