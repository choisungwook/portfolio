// Every shape, made from numbers when the page opens: the suit, the stones, the lamps, the sky.

import { R, RING, SUN, toSphere } from './ground.js';
import { TAU, clamp, cross, dot, len, lerp, mad, noise2, norm, rng, scale, set, sub, vec } from './math.js';

/** Bytes in a corner: place 3f, normal 4i8, colour 4u8, aux 4u8, bones 4u8, weights 4u8. */
export const CORNER = 32;
const n3 = (a) => norm([0, 0, 0], a);

export class Builder {
  constructor(room = 9000) {
    this.buf = new ArrayBuffer(room * CORNER);
    this.f = new Float32Array(this.buf);
    this.s = new Int8Array(this.buf);
    this.b = new Uint8Array(this.buf);
    this.i = [];
    this.count = 0;
    this.paint([200, 200, 200]);
    this.bone = 0;
  }
  /** aux: gloss, visor, lamp, spare; 0..1. */
  paint(color, aux = [0.05, 0, 0, 0]) {
    this.color = color;
    this.aux = aux;
    return this;
  }
  vert(p, n, bones, weights) {
    const k = this.count++, o = k * CORNER, l = 127 / (len(n) || 1);
    if (o + CORNER > this.buf.byteLength) throw new Error('shape has more corners than room');
    this.f.set(p, k * 8);
    for (let a = 0; a < 3; a++) this.s[o + 12 + a] = Math.round(n[a] * l);
    for (let a = 0; a < 3; a++) this.b[o + 16 + a] = this.color[a];
    this.b[o + 19] = 255;
    for (let a = 0; a < 4; a++) {
      this.b[o + 20 + a] = this.aux[a] * 255;
      this.b[o + 24 + a] = bones ? bones[a] : this.bone;
      this.b[o + 28 + a] = weights ? weights[a] : a ? 0 : 255;
    }
    return k;
  }
  tri(a, b, c) {
    this.i.push(a, b, c);
  }
  tube(points, radii, sides = 7) {
    const x = vec(), y = vec(), t = vec();
    let last = null;
    points.forEach((p, k) => {
      norm(t, sub(t, points[Math.min(k + 1, points.length - 1)], points[Math.max(k - 1, 0)]));
      norm(x, cross(x, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t));
      cross(y, t, x);
      const r = Array.isArray(radii) ? radii[k] : radii, row = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * TAU, n = [0, 1, 2].map((q) => x[q] * Math.cos(a) + y[q] * Math.sin(a));
        row.push(this.vert(mad(vec(), p, n, r), n));
      }
      if (last)
        for (let s = 0; s < sides; s++) {
          const e = (s + 1) % sides;
          this.tri(last[s], last[e], row[e]);
          this.tri(last[s], row[e], row[s]);
        }
      last = row;
    });
  }
  ball(c, r, sides = 12, squash = [1, 1, 1]) {
    const rows = sides / 2, first = this.count;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * TAU, b = (j / rows) * Math.PI;
        const n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
        this.vert(n.map((v, k) => c[k] + v * r * squash[k]), n.map((v, k) => v / squash[k]));
      }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < sides; i++) {
        const k = first + j * (sides + 1) + i, w = sides + 1;
        this.tri(k, k + 1, k + w);
        this.tri(k + 1, k + w + 1, k + w);
      }
  }
  done() {
    if (this.count > 65535) throw new Error('too many corners for 16 bit indices');
    return { data: new Uint8Array(this.buf, 0, this.count * CORNER), index: new Uint16Array(this.i), stride: CORNER };
  }
}

// ---- soft bodies: distances wrapped in one smooth skin --------------------------

/** A shape as plain numbers, all of one kind of object, so that the first run is already quick. */
const flat = (s) => {
  const b = s.box ?? s.e ?? sub(vec(), s.b, s.a);
  return {
    kind: s.box ? 0 : s.e ? 1 : 2,
    ax: s.a[0], ay: s.a[1], az: s.a[2], bx: b[0], by: b[1], bz: b[2],
    r0: s.round ?? s.r?.[0] ?? 0, r1: s.r?.[1] ?? 0, fold: s.fold ?? 0, folds: (s.folds ?? 0) * TAU,
    soft: s.soft ?? 0.025, over: s.over ?? 0, from: s,
  };
};
const along = (x, y, z, bx, by, bz) => clamp((x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz || 1));
const root = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
const distance = (s, px, py, pz) => {
  const x = px - s.ax, y = py - s.ay, z = pz - s.az, { bx, by, bz } = s;
  if (s.kind === 0) {
    const u = Math.abs(x) - bx, v = Math.abs(y) - by, w = Math.abs(z) - bz;
    return root(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) + Math.min(0, Math.max(u, v, w)) - s.r0;
  }
  if (s.kind === 1) {
    const k0 = root(x / bx, y / by, z / bz), k1 = root(x / (bx * bx), y / (by * by), z / (bz * bz));
    return k1 > 1e-6 ? (k0 * (k0 - 1)) / k1 : -Math.min(bx, by, bz);
  }
  const t = along(x, y, z, bx, by, bz);
  return root(x - bx * t, y - by * t, z - bz * t) - lerp(s.r0, s.r1, t) - (s.fold ? s.fold * Math.sin(t * s.folds) : 0);
};
/** The smooth union of some shapes. */
const union = (list, x, y, z) => {
  let d = 1e3;
  for (let i = 0; i < list.length; i++) {
    const s = list[i], e = distance(s, x, y, z), h = Math.max(s.soft - Math.abs(d - e), 0) / s.soft;
    d = Math.min(d, e) - h * h * s.soft * 0.25;
  }
  return d;
};
const BLOCK = 4; // cells along one side of a block

/**
 * Wraps shapes in a skin (surface nets) and hangs it on bones, given as [from, to] in the same pose. Most of the
 * box is empty, so it is looked through in blocks, and only blocks that the skin may pass are worked out, each
 * with the few shapes near it. Returns how many distances that took.
 */
export function wrap(b, shapes, bones, [lo, hi], cell) {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1), [nx, ny, nz] = n, sx = nx, sy = nx * ny;
  const field = new Float32Array(sy * nz), all = shapes.map(flat), far = new Float64Array(all.length);
  const m = n.map((k) => Math.ceil(k / BLOCK)), near = new Array(m[0] * m[1] * m[2]).fill(null);
  const half = ((BLOCK - 1) / 2) * cell, pad = half * Math.sqrt(3) * 1.5 + 0.03;
  let looks = 0;
  for (let bz = 0, at = 0; bz < m[2]; bz++)
    for (let by = 0; by < m[1]; by++)
      for (let bx = 0; bx < m[0]; bx++, at++) {
        const x0 = bx * BLOCK, y0 = by * BLOCK, z0 = bz * BLOCK, x1 = Math.min(nx, x0 + BLOCK), y1 = Math.min(ny, y0 + BLOCK), z1 = Math.min(nz, z0 + BLOCK);
        let d = 1e3;
        for (let i = 0; i < all.length; i++) {
          far[i] = distance(all[i], lo[0] + x0 * cell + half, lo[1] + y0 * cell + half, lo[2] + z0 * cell + half);
          d = Math.min(d, far[i]);
        }
        looks += all.length;
        const list = Math.abs(d) > pad ? null : all.filter((_, i) => far[i] < d + pad * 2 + 0.05);
        near[at] = list;
        for (let z = z0; z < z1; z++)
          for (let y = y0; y < y1; y++)
            for (let x = x0; x < x1; x++) field[x + y * sx + z * sy] = list ? union(list, lo[0] + x * cell, lo[1] + y * cell, lo[2] + z * cell) : d;
        if (list) looks += list.length * (x1 - x0) * (y1 - y0) * (z1 - z0);
      }
  const map = new Int32Array(field.length).fill(-1), step = [1, sx, sy], q = vec(), g = vec(), c = vec(), sum3 = vec();
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const i = x + y * sx + z * sy;
        let within = 0;
        for (let k = 0; k < 8; k++) if (field[i + (k & 1) + ((k >> 1) & 1) * sx + (k >> 2) * sy] < 0) within++;
        if (within === 0 || within === 8) continue;
        let hits = 0;
        set(sum3, 0, 0, 0);
        for (let e = 0; e < 12; e++) {
          const ax = e >> 2, u = (ax + 1) % 3, v = (ax + 2) % 3;
          c[ax] = 0;
          c[u] = e & 1;
          c[v] = (e >> 1) & 1;
          const j = i + c[0] + c[1] * sx + c[2] * sy, f0 = field[j], f1 = field[j + step[ax]];
          if (f0 < 0 === f1 < 0) continue;
          c[ax] = f0 / (f0 - f1);
          for (let k = 0; k < 3; k++) sum3[k] += c[k];
          hits++;
        }
        set(q, lo[0] + (x + sum3[0] / hits) * cell, lo[1] + (y + sum3[1] / hits) * cell, lo[2] + (z + sum3[2] / hits) * cell);
        const list = near[Math.floor(x / BLOCK) + (Math.floor(y / BLOCK) + Math.floor(z / BLOCK) * m[1]) * m[0]] ?? all, h = 0.006;
        g[0] = union(list, q[0] + h, q[1], q[2]) - union(list, q[0] - h, q[1], q[2]);
        g[1] = union(list, q[0], q[1] + h, q[2]) - union(list, q[0], q[1] - h, q[2]);
        g[2] = union(list, q[0], q[1], q[2] + h) - union(list, q[0], q[1], q[2] - h);
        looks += list.length * 7;
        map[i] = hang(b, q, g, list, bones);
      }
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const i = x + y * sx + z * sy, inside = field[i] < 0;
        for (let ax = 0; ax < 3; ax++) {
          if (inside === field[i + step[ax]] < 0) continue;
          const u = step[(ax + 1) % 3], v = step[(ax + 2) % 3], p0 = map[i], p1 = map[i - u], p2 = map[i - u - v], p3 = map[i - v];
          if (p0 < 0 || p1 < 0 || p2 < 0 || p3 < 0) continue;
          if (inside) {
            b.tri(p0, p1, p2);
            b.tri(p0, p2, p3);
          } else {
            b.tri(p3, p2, p1);
            b.tri(p3, p1, p0);
          }
        }
      }
  return looks;
}

/** One corner of the skin: the colour of the nearest shape, and a share in up to four of its bones. */
function hang(b, q, g, list, bones) {
  let best = list[0], bd = 1e9;
  for (const s of list) {
    const d = distance(s, q[0], q[1], q[2]) - s.over;
    if (d < bd) [bd, best] = [d, s];
  }
  const { color, aux, bones: own, blend = 0.07 } = best.from;
  const near = own.map((k) => {
    const [a, e] = bones[k], x = q[0] - a[0], y = q[1] - a[1], z = q[2] - a[2], bx = e[0] - a[0], by = e[1] - a[1], bz = e[2] - a[2], t = along(x, y, z, bx, by, bz);
    return [k, root(x - bx * t, y - by * t, z - bz * t)];
  }).sort((u, v) => u[1] - v[1]).slice(0, 4);
  const w = near.map(([, d]) => Math.max(0, 1 - (d - near[0][1]) / blend) ** 2), sum = w.reduce((u, v) => u + v, 0);
  const bytes = w.map((v) => Math.round((v / sum) * 255));
  bytes[0] += 255 - bytes.reduce((u, v) => u + v, 0);
  return b.paint(color, aux).vert(q, g, [0, 1, 2, 3].map((k) => near[k]?.[0] ?? 0), [0, 1, 2, 3].map((k) => bytes[k] ?? 0));
}

// ---- stones ----------------------------------------------------------------------

export function stone(seed) {
  const r = rng(seed), b = new Builder(400), W = 16, H = 9, p = vec();
  const cuts = Array.from({ length: 11 }, () => ({ n: n3([r() - 0.5, (r() - 0.4) * 0.9, r() - 0.5]), d: 0.55 + r() * 0.35 }));
  const at = (i, j) => {
    const a = ((i % W) / W) * TAU, e = (j / H) * Math.PI, n = [Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a)];
    let q = 1.05;
    for (const c of cuts) if (dot(n, c.n) > 0.05) q = Math.min(q, c.d / dot(n, c.n));
    return scale(vec(), n, q * (1 + 0.1 * noise2(n[0] * 3 + seed, n[1] * 3 + n[2] * 4)));
  };
  for (let j = 0; j <= H; j++)
    for (let i = 0; i <= W; i++) {
      const c = 100 + 26 * noise2(i * 0.9 + seed, j * 0.9);
      const g = cross(vec(), sub(vec(), at(i, Math.min(H, j + 1)), at(i, Math.max(0, j - 1))), sub(vec(), at(i + 1, j), at(i + W - 1, j)));
      copyInto(p, at(i, j));
      if (len(g) < 1e-6) copyInto(g, p);
      if (dot(g, p) < 0) scale(g, g, -1);
      b.paint([c * 1.55, c * 1.52, c * 1.46], [0.02, 0, 0, 0]).vert(p, g);
    }
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * (W + 1) + i;
      b.tri(k, k + 1, k + W + 1);
      b.tri(k + 1, k + W + 2, k + W + 1);
    }
  return b.done();
}
const copyInto = (o, a) => set(o, a[0], a[1], a[2]);

/** Turn that stands +y on the ground at a place, after a turn about it: [x, y, z, w]. */
export function upright(out, n, turn) {
  // From +y to n the short way, times a turn about +y.
  const w = Math.sqrt((1 + n[1]) / 2) || 1e-6, x = n[2] / (2 * w), z = -n[0] / (2 * w), c = Math.cos(turn / 2), s = Math.sin(turn / 2);
  out[0] = x * c - z * s;
  out[1] = w * s;
  out[2] = z * c + x * s;
  out[3] = w * c;
  return out;
}

/** Where each stone lies, by kind: three arrays of [x, y, z, size, turn x4]. */
export function stonePlaces(ground) {
  const lists = [[], [], []], p = vec(), n = vec(), q = [0, 0, 0, 1];
  for (let i = 0; i < ground.rocks.length; i += 6) {
    const [u, v, size, kind, turn, sunk] = ground.rocks.subarray(i, i + 6);
    toSphere(p, u, v, R + ground.height(u, v) + size * (0.45 - sunk));
    upright(q, norm(n, p), turn);
    lists[kind].push(...p, size * 0.8, ...q);
  }
  return lists.map((l) => new Float32Array(l));
}

/** A long shadow behind every stone, laid on the ground: [x, y, z, darkness] in triangles. */
export function stoneShadows(ground) {
  const across = Math.hypot(SUN[0], SUN[2]), du = -SUN[0] / across, dv = -SUN[2] / across, out = [], p = vec();
  for (let i = 0; i < ground.rocks.length; i += 6) {
    const [u, v, size] = ground.rocks.subarray(i, i + 3);
    if (size < 0.22) continue;
    const long = size * 2.5, wide = size * 0.62, rows = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5, w = wide * (1 - t * 0.72), row = [];
      for (const s of [-1, -0.5, 0.5, 1]) {
        const x = u + du * long * t - dv * w * s, y = v + dv * long * t + du * w * s;
        toSphere(p, x, y, R + ground.height(x, y) + 0.03 + size * 0.02);
        row.push([...p, Math.abs(s) < 0.9 && k < 5 ? 1 - t * 0.25 : 0]);
      }
      rows.push(row);
    }
    for (let k = 0; k < 5; k++)
      for (let s = 0; s < 3; s++) out.push(...rows[k][s], ...rows[k][s + 1], ...rows[k + 1][s + 1], ...rows[k][s], ...rows[k + 1][s + 1], ...rows[k + 1][s]);
  }
  return new Float32Array(out);
}

// ---- the ring of lamps ---------------------------------------------------------------

export const LAMPS = 16;
export function lamp() {
  const b = new Builder(500);
  b.paint([92, 92, 98], [0.4, 0, 0, 0]).tube([[0, -0.3, 0], [0, 0.34, 0], [0, 0.36, 0]], [0.045, 0.035, 0.09], 8);
  b.paint([255, 206, 128], [0.2, 0, 1, 0]).ball([0, 0.44, 0], 0.095, 12);
  return b.done();
}
export function lampPlaces(ground) {
  const out = new Float32Array(LAMPS * 8), p = vec(), n = vec(), q = [0, 0, 0, 1];
  for (let i = 0; i < LAMPS; i++) {
    const a = (i / LAMPS) * TAU, u = RING.u + Math.cos(a) * RING.r, v = RING.v + Math.sin(a) * RING.r;
    toSphere(p, u, v, R + ground.height(u, v));
    upright(q, norm(n, p), 0);
    out.set([...p, 1, ...q], i * 8);
  }
  return out;
}

// ---- grids and lists -------------------------------------------------------------------

export function globe(w = 144, h = 72) {
  const data = new Float32Array((w + 1) * (h + 1) * 3), index = new Uint16Array(w * h * 6);
  let o = 0;
  for (let j = 0; j <= h; j++)
    for (let i = 0; i <= w; i++) {
      const a = (i / w) * TAU, b = (j / h) * Math.PI;
      data.set([Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)], o);
      o += 3;
    }
  o = 0;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * (w + 1) + i;
      index.set([k, k + 1, k + w + 1, k + 1, k + w + 2, k + w + 1], o);
      o += 6;
    }
  return { data, index, stride: 12 };
}

/** n by m squares; corners are 0..n and 0..m, times the given scale. Upward is counter-clockwise. */
export function grid(n, m = n, sx = 1, sy = 1, shift = 0) {
  const data = new Float32Array((n + 1) * (m + 1) * 2), index = new Uint16Array(n * m * 6);
  for (let j = 0, o = 0; j <= m; j++) for (let i = 0; i <= n; i++) { data[o++] = i * sx; data[o++] = j * sy + shift; }
  for (let j = 0, o = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      const k = j * (n + 1) + i;
      index.set([k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2], o);
      o += 6;
    }
  return { data, index, stride: 8 };
}

/** Stars: [x, y, z, colour and brightness as four bytes], thicker toward the Milky Way. */
export function stars(n = 3400) {
  const r = rng(12), data = new ArrayBuffer(n * 16), f = new Float32Array(data), b = new Uint8Array(data), axis = n3([0.62, 0.35, -0.7]), d = vec();
  for (let i = 0; i < n; ) {
    set(d, r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
    const l = len(d);
    if (l > 1 || l < 0.1) continue;
    norm(d, d);
    if (r() > 0.35 + 0.65 * Math.exp(-(dot(d, axis) ** 2) * 14)) continue;
    f.set(d, i * 4);
    const hot = r(), k = 0.24 + 0.76 * (0.02 / (0.02 + r())) ** 0.7;
    b.set([hot < 0.25 ? 255 : 205 + hot * 40, 214 + 26 * r(), hot < 0.25 ? 200 : 255, 255 * k], i * 16 + 12);
    i++;
  }
  return { data: new Uint8Array(data), stride: 16 };
}

/** A strip for lines: [0..1 along, -1 or 1 across]. */
export function strip(n) {
  const data = new Float32Array((n + 1) * 4);
  for (let i = 0; i <= n; i++) data.set([i / n, -1, i / n, 1], i * 4);
  return { data, stride: 8 };
}

