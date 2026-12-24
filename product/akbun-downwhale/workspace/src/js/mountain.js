// The mountain: one height function, baked into a grid that the physics and the
// picture both read, so that the board always rides on the snow that is drawn.
//
// s runs down the mountain (world z = -s), d is the distance from the middle of the run.

import { clamp, fbm2, lerp, noise2, ridge2, rng, smooth } from './math.js';

export const FINISH = 3770;
export const PLACES = [
  { name: 'Blowhole Peak', s: 0 },
  { name: 'Sharkfin Edge', s: 480 },
  { name: 'The Narrows', s: 1080 },
  { name: 'Whitecap Field', s: 1560 },
  { name: 'Halfway Buoy', s: 2270 },
  { name: 'Kelpwood', s: 2540 },
  { name: 'Harbour Lights', s: 3400 },
];

export const GRID = { cell: 2, x0: -720, s0: -440, nx: 721, ns: 2401 };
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
  [0, 0.06], [16, 0.2], [48, 0.36], [300, 0.33], [450, 0.24], [600, 0.35], [900, 0.32],
  [1040, 0.4], [1130, 0.56], [1270, 0.5], [1380, 0.17], [1470, 0.12], [1570, 0.31],
  [1900, 0.34], [2200, 0.26], [2310, 0.17], [2430, 0.2], [2530, 0.36], [3000, 0.33],
  [3300, 0.27], [3450, 0.17], [3600, 0.1], [3700, 0.03], [3750, 0],
]);
/** Half the width of the open run. */
export const halfWidth = track([
  [0, 26], [450, 32], [1000, 25], [1120, 16], [1350, 21], [1540, 58], [2150, 66], [2320, 44],
  [2550, 25], [3300, 26], [3480, 27], [3700, 36], [3950, 170],
]);
const leftWall = track([
  [-120, 0], [40, 45], [250, 95], [450, 150], [1000, 175], [1120, 135], [1350, 120], [1560, 85], [2200, 100],
  [2550, 130], [3300, 140], [3560, 110], [3900, 90], [4300, 150],
]);
const rightWall = track([
  [900, 0], [1090, 110], [1350, 115], [1560, 75], [2200, 90], [2550, 120], [3300, 130],
  [3560, 105], [3900, 90], [4300, 150],
]);
const leftDrop = track([[-160, 1], [30, 0.25], [200, 0]]);
const rightDrop = track([[880, 1], [1070, 0]]);
export const forest = track([
  [1400, 0], [1560, 0.12], [2100, 0.35], [2300, 0.5], [2540, 1], [3340, 1], [3480, 0.45], [3900, 0.6],
]);

/** Middle of the run, across. */
export function centre(s) {
  const k = smooth(40, 420, s) * (1 - smooth(3350, 3640, s));
  return k * (74 * Math.sin(s / 268) + 34 * Math.sin(s / 121 + 1.3));
}
export const courseYaw = (s) => Math.atan((centre(s + 4) - centre(s - 4)) / 8);

// Height of the run itself, integrated once from the slope.
const BASE_STEP = 2;
const baseTable = (() => {
  const n = 4400 / BASE_STEP;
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
export const CLOUD_TOP = runHeight(1240);

/** Ramps to jump from: place along, place across (in half widths), length, height, half width. */
export const KICKERS = [
  [330, 0.1, 17, 1.9, 7], [640, -0.35, 18, 2.2, 7], [880, 0.3, 18, 2.3, 7], [1640, 0, 20, 2.6, 9],
  [1840, -0.25, 22, 3, 10], [2050, 0.25, 22, 3, 10], [2330, 0, 18, 2.4, 9], [2450, 0.15, 18, 2.4, 8],
  [2720, -0.2, 17, 2.1, 7], [2980, 0.25, 17, 2.1, 7], [3210, 0, 17, 2.1, 7],
];

/** Lone peaks and fins: s, x, radius, height, sharpness. */
const PEAKS = [
  [330, -300, 105, 112, 1.35], [430, -235, 62, 84, 1.5], [240, -380, 170, 95, 1.2],
  [620, -330, 150, 150, 1.3], [185, 88, 58, 58, 0.95], [250, 118, 66, 74, 1.1], [345, 175, 60, 78, 1.35], [150, 210, 60, 60, 1.3],
  [560, 170, 80, 105, 1.4], [780, 190, 90, 120, 1.4],
];

/** Height of the ground at a place, before it is baked. */
export function groundHeight(x, s) {
  const c = centre(clamp(s, 0, 4000));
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
  const calm = smooth(-10, 60, s) * (1 - smooth(3480, 3640, s));
  y += calm * (noise2(x / 46, s / 58) * 1.0 + noise2(x / 17, s / 23) * 0.22);
  const roll = smooth(1590, 1700, s) * (1 - smooth(2140, 2240, s));
  if (roll > 0) y += roll * 1.0 * Math.sin(s / 9.5 + noise2(x / 60, s / 90) * 1.6);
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
  if (s > 3800) y = lerp(y, 33, smooth(3835, 3880, s) * (1 - smooth(90, 160, a)) * (1 - smooth(4150, 4260, s)));
  const edge = smooth(560, 715, Math.abs(x)) + smooth(-190, -430, s) + smooth(4290, 4355, s);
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

  addObstacle(x, z, r, h) {
    const o = { x, z, r, h, y: this.height(x, z) };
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
export const LIFT = { bottom: 3640, top: 130, step: 90 };

/** Everything that stands on the mountain. Also registers what can be bumped into. */
export function furnish(mtn) {
  const r = rng(7);
  const trees = [];
  const rocks = [];
  const gone = (x, s) => {
    if (Math.abs(x - liftX(s)) < 7) return true;
    return s > 3470 && s < 3880 && Math.abs(x - centre(s)) < 118;
  };

  for (let tries = 0; tries < 34000 && trees.length < 5200; tries++) {
    const s = 1430 + r() * 2700;
    const w = halfWidth(s);
    const side = r() < 0.5 ? -1 : 1;
    const u = r() ** 1.9 * 240 - 4;
    if (r() > forest(s) * (u < 0 ? 0.12 : 1)) continue;
    const x = centre(s) + side * (w + u);
    if (gone(x, s) || (s > 3830 && Math.abs(x) < 165)) continue;
    const n = mtn.normal(x, -s);
    if (n[1] < 0.72 || noise2(x / 45, s / 45) < -0.25) continue;
    const size = 5 + r() * 6.5 + (u > 20 ? r() * 4 : 0);
    trees.push({ x, y: mtn.height(x, -s) - 0.25, z: -s, size, yaw: r() * 6.28, kind: r() < 0.5 ? 0 : 1, shade: r() });
    if (u < 40) mtn.addObstacle(x, -s, 0.32 + size * 0.02, size);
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
  for (let i = 0; i < 520; i++) {
    const s = 90 + r() * 1500;
    const w = halfWidth(s);
    const side = r() < 0.5 ? -1 : 1;
    const u = 1 + r() ** 2 * 80;
    const x = centre(s) + side * (w + u);
    if (Math.abs(x - liftX(s)) < 7) continue;
    rock(x, s, 0.5 + r() ** 2 * (s > 1050 && s < 1450 ? 5 : 3.4));
  }
  // A few in the run itself, to steer around.
  for (const [s, k, size] of [
    [742, 0.45, 1.5], [968, -0.5, 1.6], [1175, 0.55, 1.4], [1300, -0.55, 1.5], [1742, 0.42, 1.7], [1960, -0.4, 1.6],
  ]) rock(centre(s) + k * halfWidth(s), s, size);

  const pylons = [];
  for (let s = LIFT.top; s <= LIFT.bottom; s += LIFT.step) {
    const x = liftX(s);
    const y = mtn.height(x, -s);
    pylons.push({ x, y, z: -s, h: 12 });
    mtn.addObstacle(x, -s, 0.6, 12);
  }
  const lanterns = [];
  for (let s = 2480, i = 0; s < 3790; s += s < 3440 ? 46 : 27, i++) {
    const side = i % 2 ? 1 : -1;
    const x = centre(s) + side * Math.min(halfWidth(s) - 3, s < 3440 ? 21 : 12.5);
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
    [3500, 30], [3526, 27], [3552, 25], [3580, 24], [3608, 24], [3636, 24], [3664, 25], [3692, 28], [3722, 32], [3754, 38],
  ];
  rows.forEach(([s, d], i) => {
    for (const side of [-1, 1]) {
      const x = centre(s) + side * (d + r() * 5);
      if (side < 0 && Math.abs(x - liftX(s)) < 9 && s < 3660) continue;
      put(x, s + r() * 8, side * (Math.PI / 2) + (r() - 0.5) * 0.35, i % 3, 0.92 + r() * 0.25);
      if (r() < 0.8) put(centre(s) + side * (d + 24 + r() * 14), s + r() * 14, side * 1.5 + (r() - 0.5), (i + 1) % 3, 0.9 + r() * 0.3);
    }
  });
  const church = { x: 24, z: -3822, yaw: 0.35 };
  church.y = mtn.height(church.x, church.z) - 0.3;
  mtn.addObstacle(church.x, church.z, 9, 20);
  const fir = { x: -9, z: -3799, size: 13 };
  fir.y = mtn.height(fir.x, fir.z) - 0.2;
  mtn.addObstacle(fir.x, fir.z, 2.4, 13);
  return { houses, church, fir };
}
