// The ground of the Moon. The centre of the Moon is the origin of the world and the landing site lies
// toward +Y. A place on the ground has two numbers, u and v: metres from the site, measured along the
// ground, so u and v hold over the whole globe and only the far side is stretched.

import { TAU, clamp, fbm2, lerp, noise2, rng, set, smooth } from './math.js';

/** Metres. The real Moon is 965 times larger; `REAL` turns ours into its. */
export const R = 1800;
export const REAL = 1737400 / R;
/** Where the sunlight comes from: low over the site, so that every stone has a long shadow. */
export const SUN = (() => {
  const high = 0.31, way = 0.35; // radians
  return [Math.cos(high) * Math.cos(way), Math.sin(high), Math.cos(high) * Math.sin(way)];
})();
/** The ring that lets go of you, and how far its lamps stand from the middle. */
export const RING = { u: 118, v: -172, r: 7 };

export const SITE = 1280; // half the side of the map of heights
export const N = 640;
const CELL = (SITE * 2) / N;
export const TILES = [{ size: 41, seed: 7 }, { size: 97, seed: 23 }]; // small ground, repeated
export const T = 256;

/** A bowl with a raised rim: depth at a distance of `d` radii from the middle. */
export const bowl = (d) => (d >= 2.2 ? 0 : d < 1 ? (d * d - 1) * 0.34 + 0.09 * smooth(0.55, 1, d) : 0.09 * ((2.2 - d) / 1.2) ** 3);

export function toSphere(out, u, v, r = 1) {
  const s = Math.sqrt(u * u + v * v), a = s / R;
  const k = s > 1e-9 ? Math.sin(a) / s : 1 / R;
  return set(out, u * k * r, Math.cos(a) * r, v * k * r);
}
/** Writes u and v of a point into out[0] and out[1]. */
export function toPlane(out, p) {
  const h = Math.sqrt(p[0] * p[0] + p[2] * p[2]);
  const k = h > 1e-9 ? (Math.atan2(h, p[1]) * R) / h : 0;
  out[0] = p[0] * k;
  out[1] = p[2] * k;
  return out;
}

export class Ground {
  constructor() {
    this.map = this.shape();
    this.tiles = TILES.map(({ size, seed }) => tile(size, seed));
    this.rocks = this.scatter();
  }

  /** Large forms: craters down to about ten metres, swells, and a few hills that make a skyline. */
  shape() {
    const h = new Float32Array(N * N), r = rng(1720);
    const stamp = (u, v, rad, deep) => {
      const reach = rad * 2.2, x = (u + SITE) / CELL, y = (v + SITE) / CELL, w = reach / CELL;
      const wob = r() * 60;
      for (let j = Math.max(0, Math.ceil(y - w)); j <= Math.min(N - 1, y + w); j++)
        for (let i = Math.max(0, Math.ceil(x - w)); i <= Math.min(N - 1, x + w); i++) {
          const dx = i - x, dy = j - y;
          const rough = 1 + 0.09 * noise2(wob + (dx / w) * 3, wob + (dy / w) * 3);
          h[j * N + i] += bowl((Math.sqrt(dx * dx + dy * dy) * CELL * rough) / rad) * rad * deep;
        }
    };
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const u = i * CELL - SITE, v = j * CELL - SITE;
        h[j * N + i] = 7 * fbm2(u / 260 + 9, v / 260 + 4, 4);
      }
    // Hills, seen from the site against the sky. The ground falls away so fast that far ones would hide.
    for (const [u, v, w, top] of [[-250, -190, 120, 52], [-330, -20, 95, 34], [260, 190, 130, 46], [30, 330, 110, 40], [330, -330, 140, 62], [-40, -430, 120, 50]])
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const x = (i * CELL - SITE - u) / w, y = (j * CELL - SITE - v) / w, d = x * x + y * y;
          if (d < 6) h[j * N + i] += top * Math.exp(-d) * (1 + 0.4 * fbm2(x * 1.7 + u, y * 1.7 + v, 4));
        }
    for (let k = 0; k < 1500; k++) {
      const rad = Math.min(150, 8 / (0.012 + r()) ** 0.8);
      const u = (r() * 2 - 1) * SITE, v = (r() * 2 - 1) * SITE;
      const free = Math.min(Math.hypot(u, v) - 55, Math.hypot(u - RING.u, v - RING.v) - 40);
      if (rad * 1.5 > free && rad > 11) continue; // open ground where people land and where they leave
      stamp(u, v, rad, 0.55 + r() * 0.4);
    }
    stamp(RING.u, RING.v, 30, 0.42);
    // Level inside the ring, and nothing at all at the edge of the map.
    const floor = h[Math.round((RING.v + SITE) / CELL) * N + Math.round((RING.u + SITE) / CELL)];
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const u = i * CELL - SITE, v = j * CELL - SITE, o = j * N + i;
        h[o] = lerp(floor, h[o], smooth(RING.r + 2, RING.r + 15, Math.hypot(u - RING.u, v - RING.v)));
        h[o] *= 1 - smooth(SITE * 0.78, SITE * 0.96, Math.hypot(u, v));
      }
    return h;
  }

  /** The large forms alone, smooth in value and in slope (cubic B-spline; the shader does the same). */
  broad(u, v) {
    const x = (u + SITE) / CELL, y = (v + SITE) / CELL;
    const i = Math.floor(x), j = Math.floor(y);
    if (i < 1 || j < 1 || i > N - 3 || j > N - 3) return 0;
    const fx = x - i, fy = y - j, m = this.map;
    const a0 = (1 - fx) ** 3 / 6, a1 = (3 * fx ** 3 - 6 * fx * fx + 4) / 6, a3 = fx ** 3 / 6, a2 = 1 - a0 - a1 - a3;
    const b0 = (1 - fy) ** 3 / 6, b1 = (3 * fy ** 3 - 6 * fy * fy + 4) / 6, b3 = fy ** 3 / 6, b2 = 1 - b0 - b1 - b3;
    const o = (j - 1) * N + i - 1;
    return b0 * (a0 * m[o] + a1 * m[o + 1] + a2 * m[o + 2] + a3 * m[o + 3])
      + b1 * (a0 * m[o + N] + a1 * m[o + N + 1] + a2 * m[o + N + 2] + a3 * m[o + N + 3])
      + b2 * (a0 * m[o + 2 * N] + a1 * m[o + 2 * N + 1] + a2 * m[o + 2 * N + 2] + a3 * m[o + 2 * N + 3])
      + b3 * (a0 * m[o + 3 * N] + a1 * m[o + 3 * N + 1] + a2 * m[o + 3 * N + 2] + a3 * m[o + 3 * N + 3]);
  }

  /** What a boot stands on, in metres above the round Moon. */
  height(u, v) {
    let h = this.broad(u, v);
    const flat = smooth(RING.r - 1, RING.r + 6, Math.hypot(u - RING.u, v - RING.v));
    for (let k = 0; k < 2; k++) h += small(this.tiles[k], u, v) * flat;
    return h;
  }

  /** The way up from the ground at a place, in the frame of the plane: writes [-dh/du, 1, -dh/dv]. */
  slope(out, u, v) {
    const e = 0.35;
    return set(out, (this.height(u - e, v) - this.height(u + e, v)) / (2 * e), 1, (this.height(u, v - e) - this.height(u, v + e)) / (2 * e));
  }

  /** Stones: [u, v, size, kind, turn, sunk] each. Only the big ones are in the way. */
  scatter() {
    const r = rng(404), n = 420, rocks = new Float32Array(n * 6);
    let o = 0;
    while (o < rocks.length) {
      const far = 14 + 330 * r() ** 0.8, a = r() * TAU;
      const u = Math.cos(a) * far + RING.u * 0.4, v = Math.sin(a) * far + RING.v * 0.4;
      const size = Math.min(2.6, 0.12 / (0.03 + r()) ** 0.95);
      if (Math.hypot(u - RING.u, v - RING.v) < RING.r + 4 + size || Math.hypot(u, v) < 7 + size * 3) continue;
      rocks.set([u, v, size, Math.floor(r() * 3), r() * TAU, 0.2 + r() * 0.35], o);
      o += 6;
    }
    return rocks;
  }

  /** For the card: two slopes and how much of the Sun each place sees, ten bits each. */
  look() {
    const out = new Uint32Array(N * N), at = (i, j) => this.map[clamp(j, 0, N - 1) * N + clamp(i, 0, N - 1)];
    const across = Math.hypot(SUN[0], SUN[2]), sx = SUN[0] / across, sz = SUN[2] / across, tan = SUN[1] / across;
    const ten = (x) => Math.round(clamp(x) * 1023);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const h = at(i, j);
        let block = -1; // tangent of the highest thing between here and the Sun
        for (let d = 1.4; d < 60; d += 0.7 + d * 0.06) {
          const x = Math.round(i + sx * d), y = Math.round(j + sz * d);
          if (x < 0 || y < 0 || x >= N || y >= N) break;
          const far = d * CELL;
          block = Math.max(block, (this.map[y * N + x] - h - (far * far) / (2 * R)) / far);
        }
        // Walking toward the Sun raises it, because the ground bends.
        const high = tan + ((i * CELL - SITE) * sx + (j * CELL - SITE) * sz) / R;
        const su = (at(i + 1, j) - at(i - 1, j)) / (2 * CELL), sv = (at(i, j + 1) - at(i, j - 1)) / (2 * CELL);
        out[j * N + i] = ten(su / 2 + 0.5) | (ten(sv / 2 + 0.5) << 10) | (ten(smooth(-0.035, 0.05, high - block)) << 20) | (3 << 30);
      }
    return out;
  }
}

/** Ground up close, one square that repeats: craters from a hand to a few metres wide, and grit. */
function tile(size, seed) {
  const r = rng(seed), h = new Float32Array(T * T), px = size / T;
  const n = 260;
  for (let k = 0; k < n; k++) {
    const rad = Math.min(size * 0.075, 0.24 / (0.018 + r()) ** 0.8), x = r() * T, y = r() * T, w = (rad * 2.2) / px;
    const deep = 0.4 + r() * 0.5;
    for (let j = Math.ceil(y - w); j <= y + w; j++)
      for (let i = Math.ceil(x - w); i <= x + w; i++)
        h[(j & (T - 1)) * T + (i & (T - 1))] += bowl((Math.hypot(i - x, j - y) * px) / rad) * rad * deep;
  }
  for (let j = 0; j < T; j++)
    for (let i = 0; i < T; i++) h[j * T + i] += (0.05 * fbm2((i / T) * 16 + seed, (j / T) * 16, 4, 16) * size) / 41;
  return { size, h };
}

function small({ size, h }, u, v) {
  const x = (u / size) * T, y = (v / size) * T, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const a = (j & (T - 1)) * T, b = ((j + 1) & (T - 1)) * T, c = i & (T - 1), d = (i + 1) & (T - 1);
  return lerp(lerp(h[a + c], h[a + d], fx), lerp(h[b + c], h[b + d], fx), fy);
}

/** A tile for the card: two slopes, sunlight, and brightness, a byte each; and its heights apart. */
export function tileForCard({ size, h }) {
  const out = new Uint8Array(T * T * 4), px = size / T, m = T - 1;
  const across = Math.hypot(SUN[0], SUN[2]), sx = SUN[0] / across, sz = SUN[2] / across, tan = SUN[1] / across;
  for (let j = 0; j < T; j++)
    for (let i = 0; i < T; i++) {
      const at = (x, y) => h[((j + y) & m) * T + ((i + x) & m)], o = (j * T + i) * 4, here = at(0, 0);
      let block = -1;
      for (let d = 1; d < 26; d += 0.8 + d * 0.05) block = Math.max(block, (at(Math.round(sx * d), Math.round(sz * d)) - here) / (d * px));
      out[o] = clamp(((at(1, 0) - at(-1, 0)) / (2 * px)) * 100 + 128, 0, 255);
      out[o + 1] = clamp(((at(0, 1) - at(0, -1)) / (2 * px)) * 100 + 128, 0, 255);
      out[o + 2] = 255 * smooth(-0.06, 0.07, tan - block);
      out[o + 3] = clamp(128 + 90 * fbm2(i / 8 + size, j / 8, 5, 32), 0, 255);
    }
  return out;
}
