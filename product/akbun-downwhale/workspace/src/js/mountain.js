// The mountain: one height function, baked into a grid that the physics and the
// picture both read, so that the board always rides on the snow that is drawn.
//
// s runs down the mountain (world z = -s), d is the distance from the middle of the run.

import { clamp, fbm2, lerp, noise2, ridge2, rng, smooth } from './math.js';

export const FINISH = 1510;
/** Where each named place begins. The names are `place0` and on in words.js. */
export const PLACES = [
  { s: 0 }, // Blowhole Peak
  { s: 245 }, // Sharkfin Edge
  { s: 405 }, // The Narrows
  { s: 605 }, // Whitecap Field
  { s: 835 }, // Halfway Buoy
  { s: 965 }, // Kelpwood
  { s: 1200 }, // Harbour Lights
];

/** Terraces of deep snow between the fast parts: the board sinks in, and there is time to look around. */
export const DRIFTS = [[497, 580], [827, 913]];
export const drift = (s) => DRIFTS.reduce((most, [a, b]) => Math.max(most, smooth(a, a + 30, s) * (1 - smooth(b - 14, b, s))), 0);

export const GRID = { cell: 2, x0: -720, s0: -440, nx: 721, ns: 1271 };
const LOW = -260; // the ground nobody sees, under the clouds and past the edges

/** Smooth interpolation through [s, value] rows. */
function track(rows) {
  return (s) => {
    if (s <= rows[0][0]) return rows[0][1];
    for (let i = 1; i < rows.length; i++) {
      if (s <= rows[i][0]) {
        const [a, va] = rows[i - 1];
        const [b, vb] = rows[i];
        return lerp(va, vb, smooth(a, b, s));
      }
    }
    return rows[rows.length - 1][1];
  };
}

const slope = track([
  [0, 0.06], [16, 0.2], [48, 0.36], [175, 0.35], [236, 0.27], [298, 0.36], [375, 0.37],
  [445, 0.46], [484, 0.38], [522, 0.17], [563, 0.17], [605, 0.33],
  [753, 0.36], [810, 0.3], [848, 0.16], [896, 0.18], [948, 0.36], [1106, 0.35],
  [1176, 0.29], [1250, 0.2], [1350, 0.1], [1440, 0.03], [1490, 0],
]);
/** Half the width of the open run. */
export const halfWidth = track([
  [0, 26], [236, 32], [375, 25], [422, 16], [497, 22], [601, 52], [778, 58], [852, 42],
  [965, 25], [1161, 26], [1230, 27], [1440, 36], [1690, 170],
]);
const leftWall = track([
  [-120, 0], [40, 45], [184, 95], [268, 150], [375, 175], [422, 135], [505, 120], [605, 85], [802, 100],
  [965, 130], [1161, 140], [1300, 110], [1640, 90], [2040, 150],
]);
const rightWall = track([
  [329, 0], [413, 110], [505, 115], [605, 75], [802, 90], [965, 120], [1161, 130],
  [1300, 105], [1640, 90], [2040, 150],
]);
const leftDrop = track([[-160, 1], [30, 0.25], [184, 0]]);
const rightDrop = track([[321, 1], [405, 0]]);
export const forest = track([
  [513, 0], [605, 0.12], [778, 0.35], [844, 0.5], [965, 1], [1161, 1], [1230, 0.45], [1640, 0.6],
]);

/** Middle of the run, across. */
export function centre(s) {
  const k = smooth(40, 280, s) * (1 - smooth(1150, 1390, s));
  return k * (74 * Math.sin(s / 268) + 34 * Math.sin(s / 121 + 1.3));
}
export const courseYaw = (s) => Math.atan((centre(s + 4) - centre(s - 4)) / 8);

// Height of the run itself, integrated once from the slope.
const BASE_STEP = 2;
const baseTable = (() => {
  const n = 2150 / BASE_STEP;
  const t = new Float64Array(n + 1);
  t[n] = 34;
  for (let i = n - 1; i >= 0; i--) t[i] = t[i + 1] + slope((i + 0.5) * BASE_STEP) * BASE_STEP;
  return t;
})();
export function runHeight(s) {
  if (s < 0) return baseTable[0] - (s * s) / 420 - Math.max(0, -s - 60) * 0.9;
  const f = Math.min(s / BASE_STEP, baseTable.length - 1.001);
  const i = Math.floor(f);
  return lerp(baseTable[i], baseTable[i + 1], f - i);
}
/** The sea of cloud lies where the col is. */
export const CLOUD_TOP = runHeight(455);

/** Ramps to jump from: place along, place across (in half widths), length, height, half width. */
export const KICKERS = [
  [162, 0.05, 17, 1.9, 8], [302, -0.15, 18, 2.2, 8], [642, 0, 20, 2.2, 10], [745, -0.15, 22, 2.5, 11],
  [946, 0, 18, 2.4, 9], [1062, 0, 17, 2.2, 8], [1156, 0, 17, 2, 8],
];
/** The next ramp ahead of a place that the way `x` leads to, and how far its lip is. */
export function rampAhead(x, s) {
  for (const [ks, kd, kl, , kw] of KICKERS) {
    const left = ks + kl - s;
    if (left > 0 && left < 70 && Math.abs(x - centre(ks + kl) - kd * halfWidth(ks + kl)) < kw + left * 0.5) return left;
  }
  return Infinity;
}

/** Lone peaks and fins: s, x, radius, height, sharpness. */
const PEAKS = [
  [330, -300, 105, 112, 1.35], [430, -235, 62, 84, 1.5], [240, -380, 170, 95, 1.2],
  [470, -330, 150, 150, 1.3], [185, 88, 58, 58, 0.95], [250, 118, 66, 74, 1.1], [345, 175, 60, 78, 1.35], [150, 210, 60, 60, 1.3],
  [400, 190, 80, 105, 1.4], [540, 200, 90, 120, 1.4],
];

/** Height of the ground at a place, before it is baked. */
export function groundHeight(x, s) {
  const c = centre(clamp(s, 0, 1750));
  const d = x - c;
  const w = halfWidth(s);
  const a = Math.abs(d);
  const u = Math.max(0, a - w);
  const left = d < 0;
  const wall = left ? leftWall(s) : rightWall(s);
  const drop = left ? leftDrop(s) : rightDrop(s);
  let y = runHeight(s);

  // The top is a dome.
  if (s < 70) y -= (d * d) / 130 * (1 - smooth(14, 70, s));

  // Wind-packed swells, and rollers in the meadow.
  const calm = smooth(-10, 60, s) * (1 - smooth(1220, 1380, s));
  y += calm * (noise2(x / 46, s / 58) * 1.0 + noise2(x / 17, s / 23) * 0.22);
  const roll = smooth(613, 662, s) * (1 - smooth(761, 802, s));
  if (roll > 0) y += roll * 0.65 * Math.sin(s / 9.5 + noise2(x / 60, s / 90) * 1.6);
  // The run is a shallow trough: it brings you back to the middle.
  y += calm * smooth(0.35, 1.05, a / w) * 1.7;

  if (u < 40) {
    for (const [ks, kd, kl, kh, kw] of KICKERS) {
      const t = (s - ks) / kl;
      if (t <= -0.02 || t >= 1.5) continue;
      const across = (d - kd * w) / kw;
      const side = 1 - smooth(0.62, 1.15, Math.abs(across));
      if (side <= 0) continue;
      const up = t < 1 ? Math.max(0, t) ** 1.9 : 1 - smooth(1, 1.42, t);
      y += kh * up * side;
    }
  }

  if (u > 0) {
    const crag = ridge2(x / 210 + 3.1, s / 250, 6);
    const rough = smooth(18, 110, u);
    if (wall > 0) {
      y += smooth(0, 46, u) * 7 * Math.min(1, wall / 60);
      const climb = smooth(16, 230, u);
      y += climb * wall * (0.3 + 0.95 * crag);
      y += rough * (ridge2(x / 52, s / 46 + 9, 4) - 0.4) * 17 * Math.min(1, wall / 90);
    }
    if (drop > 0) {
      const lip = smooth(0, 9, u) * (1 - smooth(9, 26, u)) * 2.6;
      const fall = Math.max(0, u - 12);
      y += drop * (lip - Math.min(fall * 0.42 + (fall * fall) / 190, 460));
      y += drop * rough * (crag - 0.35) * 62;
    }
    y += rough * fbm2(x / 38, s / 38, 3) * 5;
  }

  for (const [ps, px, r, h, k] of PEAKS) {
    const dx = x - px;
    const ds = s - ps;
    if (Math.abs(dx) > r * 1.5 || Math.abs(ds) > r * 1.5 || u < 8) continue;
    const warp = 1 + 0.42 * noise2(x / 24 + 7, s / 24) + 0.2 * noise2(x / 9, s / 9 + 3);
    const q = 1 - (Math.hypot(dx, ds) / r) * warp;
    if (q > 0) y += h * q ** k * smooth(8, 40, u);
  }

  // The lake past the village, and the world's edge.
  if (s > 1540) y = lerp(y, 33, smooth(1575, 1620, s) * (1 - smooth(90, 160, a)) * (1 - smooth(1890, 2000, s)));
  const edge = smooth(560, 715, Math.abs(x)) + smooth(-190, -430, s) + smooth(2030, 2095, s);
  return Math.max(LOW, lerp(y, LOW, clamp(edge)));
}

/** Heights on a grid, read back through a cubic B-spline (the vertex shader does the same). */
export class Mountain {
  constructor() {
    this.heights = new Float32Array(GRID.nx * GRID.ns);
    this.rows = 0;
    this.obstacles = [];
    this.cells = new Map();
  }

  /** Bake some rows; returns true when the mountain is whole. */
  bake(rows = GRID.ns) {
    const { nx, ns, cell, x0, s0 } = GRID;
    const end = Math.min(ns, this.rows + rows);
    for (let j = this.rows; j < end; j++)
      for (let i = 0; i < nx; i++) this.heights[j * nx + i] = groundHeight(x0 + i * cell, s0 + j * cell);
    this.rows = end;
    return end === ns;
  }

  /** Height, and the slope across and along if `g` is given. */
  height(x, z, g) {
    const { nx, ns, cell, x0, s0 } = GRID;
    const fx = clamp((x - x0) / cell, 1, nx - 2.001);
    const fs = clamp((-z - s0) / cell, 1, ns - 2.001);
    const i = Math.floor(fx);
    const j = Math.floor(fs);
    const t = fx - i;
    const v = fs - j;
    const a0 = ((1 - t) ** 3) / 6, a3 = t ** 3 / 6;
    const a1 = (3 * t ** 3 - 6 * t * t + 4) / 6, a2 = 1 - a0 - a1 - a3;
    const b0 = ((1 - v) ** 3) / 6, b3 = v ** 3 / 6;
    const b1 = (3 * v ** 3 - 6 * v * v + 4) / 6, b2 = 1 - b0 - b1 - b3;
    const H = this.heights;
    const o = (j - 1) * nx + i - 1;
    const row = (k) => a0 * H[k] + a1 * H[k + 1] + a2 * H[k + 2] + a3 * H[k + 3];
    const r0 = row(o), r1 = row(o + nx), r2 = row(o + 2 * nx), r3 = row(o + 3 * nx);
    if (g) {
      const da0 = -((1 - t) ** 2) / 2, da1 = (3 * t * t - 4 * t) / 2, da3 = (t * t) / 2;
      const da2 = -da0 - da1 - da3;
      const drow = (k) => da0 * H[k] + da1 * H[k + 1] + da2 * H[k + 2] + da3 * H[k + 3];
      const db0 = -((1 - v) ** 2) / 2, db1 = (3 * v * v - 4 * v) / 2, db3 = (v * v) / 2;
      const db2 = -db0 - db1 - db3;
      g[0] = (b0 * drow(o) + b1 * drow(o + nx) + b2 * drow(o + 2 * nx) + b3 * drow(o + 3 * nx)) / cell;
      g[1] = -(db0 * r0 + db1 * r1 + db2 * r2 + db3 * r3) / cell; // along z, which runs uphill
    }
    return b0 * r0 + b1 * r1 + b2 * r2 + b3 * r3;
  }

  normal(x, z) {
    const g = [0, 0];
    this.height(x, z, g);
    const l = Math.hypot(g[0], 1, g[1]);
    return [-g[0] / l, 1 / l, -g[1] / l];
  }

  addObstacle(x, z, r, h, tree = false) {
    const o = { x, z, r, h, tree, y: this.height(x, z) };
    this.obstacles.push(o);
    const k = `${Math.floor(x / 16)},${Math.floor(z / 16)}`;
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k).push(o);
  }

  *near(x, z) {
    const i = Math.floor(x / 16);
    const j = Math.floor(z / 16);
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++) yield* this.cells.get(`${a},${b}`) ?? [];
  }
}

/** Where the lift runs: beside the run, on the left, clear of it all the way. */
export const liftX = (s) => centre(s) - halfWidth(s) - 15;
export const LIFT = { bottom: 1390, top: 130, step: 90 };

/** Everything that stands on the mountain. Also registers what can be bumped into. */
export function furnish(mtn) {
  const r = rng(7);
  const trees = [];
  const rocks = [];
  const gone = (x, s) => {
    if (Math.abs(x - liftX(s)) < 7) return true;
    return s > 1210 && s < 1620 && Math.abs(x - centre(s)) < 118;
  };

  for (let tries = 0; tries < 18000 && trees.length < 3000; tries++) {
    const s = 522 + r() * 1350;
    const w = halfWidth(s);
    const side = r() < 0.5 ? -1 : 1;
    const u = r() ** 1.9 * 240 - 4;
    if (r() > forest(s) * (u < 0 ? 0.12 : 1)) continue;
    const x = centre(s) + side * (w + u);
    if (gone(x, s) || (s > 1570 && Math.abs(x) < 165)) continue;
    const n = mtn.normal(x, -s);
    if (n[1] < 0.72 || noise2(x / 45, s / 45) < -0.25) continue;
    const size = 5 + r() * 6.5 + (u > 20 ? r() * 4 : 0);
    trees.push({ x, y: mtn.height(x, -s) - 0.25, z: -s, size, yaw: r() * 6.28, kind: r() < 0.5 ? 0 : 1, shade: r() });
    if (u < 40) mtn.addObstacle(x, -s, 0.32 + size * 0.02, size, true);
  }

  const rock = (x, s, size, bump = true) => {
    const y = mtn.height(x, -s) - size * 0.28;
    rocks.push({ x, y, z: -s, size, yaw: r() * 6.28, kind: Math.floor(r() * 3), tall: 0.75 + r() * 0.75 });
    if (bump) mtn.addObstacle(x, -s, size * 0.82, size);
  };
  // The outcrop on the right of the first picture, and the stones about it.
  for (const [s, x, size] of [
    [44, 33, 5.4], [50, 39, 4.6], [40, 41, 3.8], [57, 45, 6], [37, 30, 1.7], [48, 28.5, 1.4], [62, 51, 5],
    [34, 36, 1.5], [53, 32, 1.9], [66, 40, 2.2],
  ]) rock(x, s, size);
  for (let i = 0; i < 220; i++) {
    const s = 90 + r() * 530;
    const w = halfWidth(s);
    const side = r() < 0.5 ? -1 : 1;
    const u = 1 + r() ** 2 * 80;
    const x = centre(s) + side * (w + u);
    if (Math.abs(x - liftX(s)) < 7) continue;
    rock(x, s, 0.5 + r() ** 2 * (s > 390 && s < 540 ? 5 : 3.4));
  }
  // A few in the run itself, to steer around.
  for (const [s, k, size] of [
    [275, 0.6, 1.5], [363, -0.55, 1.6], [426, 0.6, 1.3], [687, 0.45, 1.7], [782, 0.42, 1.6],
  ]) rock(centre(s) + k * halfWidth(s), s, size);

  const pylons = [];
  for (let s = LIFT.top; s <= LIFT.bottom; s += LIFT.step) {
    const x = liftX(s);
    const y = mtn.height(x, -s);
    pylons.push({ x, y, z: -s, h: 12 });
    mtn.addObstacle(x, -s, 0.6, 12);
  }
  const lanterns = [];
  for (let s = 930, i = 0; s < 1530; s += s < 1180 ? 40 : 27, i++) {
    const side = i % 2 ? 1 : -1;
    const x = centre(s) + side * Math.min(halfWidth(s) - 3, s < 1180 ? 21 : 12.5);
    lanterns.push({ x, y: mtn.height(x, -s), z: -s, side });
    mtn.addObstacle(x, -s, 0.15, 2.5);
  }
  return { trees, rocks, pylons, lanterns, village: village(mtn) };
}

/** Houses round a square, with the way through left open. */
function village(mtn) {
  const r = rng(31);
  const houses = [];
  const put = (x, s, yaw, kind, size = 1) => {
    houses.push({ x, y: mtn.height(x, -s) - 0.25, z: -s, yaw, kind, size });
    for (const k of [-0.5, 0.5]) {
      const ox = Math.cos(yaw) * 3 * k * size;
      const oz = -Math.sin(yaw) * 3 * k * size;
      mtn.addObstacle(x + ox, -s + oz, 4.6 * size, 8);
    }
  };
  const rows = [
    [1240, 30], [1266, 27], [1292, 25], [1320, 24], [1348, 24], [1376, 24], [1404, 25], [1432, 28], [1462, 32], [1494, 38],
  ];
  rows.forEach(([s, d], i) => {
    for (const side of [-1, 1]) {
      const x = centre(s) + side * (d + r() * 5);
      if (side < 0 && Math.abs(x - liftX(s)) < 9 && s < 1410) continue;
      put(x, s + r() * 8, side * (Math.PI / 2) + (r() - 0.5) * 0.35, i % 3, 0.92 + r() * 0.25);
      if (r() < 0.8) put(centre(s) + side * (d + 24 + r() * 14), s + r() * 14, side * 1.5 + (r() - 0.5), (i + 1) % 3, 0.9 + r() * 0.3);
    }
  });
  const church = { x: 24, z: -1562, yaw: 0.35 };
  church.y = mtn.height(church.x, church.z) - 0.3;
  mtn.addObstacle(church.x, church.z, 9, 20);
  const fir = { x: -9, z: -1539, size: 13 };
  fir.y = mtn.height(fir.x, fir.z) - 0.2;
  mtn.addObstacle(fir.x, fir.z, 2.4, 13, true);
  return { houses, church, fir };
}
