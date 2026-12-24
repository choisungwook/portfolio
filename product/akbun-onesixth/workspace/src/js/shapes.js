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

const ab = vec(), ap = vec();
const segment = (p, a, b) => {
  sub(ab, b, a);
  const t = clamp(dot(sub(ap, p, a), ab) / (dot(ab, ab) || 1));
  return [len(mad(ap, ap, ab, -t)), t];
};
const distance = (p, s) => {
  if (s.box) {
    const x = Math.abs(p[0] - s.a[0]) - s.box[0], y = Math.abs(p[1] - s.a[1]) - s.box[1], z = Math.abs(p[2] - s.a[2]) - s.box[2];
    return Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(0, Math.max(x, y, z)) - s.round;
  }
  if (s.e) {
    const x = p[0] - s.a[0], y = p[1] - s.a[1], z = p[2] - s.a[2], [a, b, c] = s.e;
    const k0 = Math.hypot(x / a, y / b, z / c), k1 = Math.hypot(x / (a * a), y / (b * b), z / (c * c));
    return k1 > 1e-6 ? (k0 * (k0 - 1)) / k1 : -Math.min(a, b, c);
  }
  const [d, t] = segment(p, s.a, s.b);
  return d - lerp(s.r[0], s.r[1], t) - (s.fold ? s.fold * Math.sin(t * s.folds * TAU) : 0);
};

/** Wraps shapes in a skin (surface nets) and hangs it on bones, given as [from, to] in the same pose. */
export function wrap(b, shapes, bones, [lo, hi], cell) {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1), sx = n[0], sy = n[0] * n[1];
  const field = new Float32Array(sy * n[2]), p = vec();
  const soft = (q) => {
    let d = 1e3;
    for (const s of shapes) {
      const e = distance(q, s), k = s.soft ?? 0.025, h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  };
  for (let z = 0, o = 0; z < n[2]; z++)
    for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) field[o++] = soft(set(p, lo[0] + x * cell, lo[1] + y * cell, lo[2] + z * cell));
  const map = new Int32Array(field.length).fill(-1), step = [1, sx, sy];
  for (let z = 0; z < n[2] - 1; z++)
    for (let y = 0; y < n[1] - 1; y++)
      for (let x = 0; x < n[0] - 1; x++) {
        const i = x + y * sx + z * sy, at = [0, 0, 0];
        let hits = 0;
        for (let e = 0; e < 12; e++) {
          const ax = e >> 2, u = (ax + 1) % 3, v = (ax + 2) % 3, c = [0, 0, 0];
          c[u] = e & 1;
          c[v] = (e >> 1) & 1;
          const j = i + c[0] + c[1] * sx + c[2] * sy, f0 = field[j], f1 = field[j + step[ax]];
          if (f0 < 0 === f1 < 0) continue;
          c[ax] = f0 / (f0 - f1);
          for (let k = 0; k < 3; k++) at[k] += c[k];
          hits++;
        }
        if (!hits) continue;
        const q = [lo[0] + (x + at[0] / hits) * cell, lo[1] + (y + at[1] / hits) * cell, lo[2] + (z + at[2] / hits) * cell], g = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
          const keep = q[k];
          q[k] = keep + 0.006;
          g[k] = soft(q);
          q[k] = keep - 0.006;
          g[k] -= soft(q);
          q[k] = keep;
        }
        let best = shapes[0], bd = 1e9;
        for (const s of shapes) {
          const d = distance(q, s) - (s.over ?? 0);
          if (d < bd) [bd, best] = [d, s];
        }
        const near = best.bones.map((k) => [k, segment(q, bones[k][0], bones[k][1])[0]]).sort((u, v) => u[1] - v[1]).slice(0, 4);
        const w = near.map(([, d]) => Math.max(0, 1 - (d - near[0][1]) / (best.blend ?? 0.07)) ** 2), sum = w.reduce((u, v) => u + v, 0);
        const bytes = w.map((v) => Math.round((v / sum) * 255));
        bytes[0] += 255 - bytes.reduce((u, v) => u + v, 0);
        b.paint(best.color, best.aux);
        map[i] = b.vert(q, g, [0, 1, 2, 3].map((k) => near[k]?.[0] ?? 0), [0, 1, 2, 3].map((k) => bytes[k] ?? 0));
      }
  for (let z = 1; z < n[2] - 1; z++)
    for (let y = 1; y < n[1] - 1; y++)
      for (let x = 1; x < n[0] - 1; x++) {
        const i = x + y * sx + z * sy;
        for (let ax = 0; ax < 3; ax++) {
          const inside = field[i] < 0;
          if (inside === field[i + step[ax]] < 0) continue;
          const u = step[(ax + 1) % 3], v = step[(ax + 2) % 3], q = [map[i], map[i - u], map[i - u - v], map[i - v]];
          if (q.includes(-1)) continue;
          if (!inside) q.reverse();
          b.tri(q[0], q[1], q[2]);
          b.tri(q[0], q[2], q[3]);
        }
      }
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

