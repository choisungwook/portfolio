// Every shape in the game, made from numbers when the page opens.

import { TAU, add, clamp, cross, dot, len, lerp, mad, mul, noise2, noise3, norm, rng, sub } from './math.js';
import { VERTEX_BYTES } from './gl.js';

export const hex = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

export class Builder {
  constructor() {
    this.count = 0;
    this.corners = 0;
    this.room(256);
    this.i = new Uint32Array(1024);
    this.paint(0xffffff);
    this.at();
  }

  /**
   * Numbers go straight to where the graphics card will read them. As lists of lists the same shapes
   * took over 150 MB for a moment, which is when a phone gives up on a page.
   */
  room(n) {
    const u = new Uint8Array(n * VERTEX_BYTES);
    if (this.u) u.set(this.u);
    this.u = u;
    this.f = new Float32Array(u.buffer);
    this.s = new Int8Array(u.buffer);
  }

  /** Colour, light given off, and aux: snow on top, sway, gloss, light let through (0..1). */
  paint(color, { glow = 0, snow = 0, sway = 0, gloss = 0, thin = 0 } = {}) {
    this.color = [...hex(color), glow * 255];
    this.aux = [snow * 255, sway * 255, gloss * 255, thin * 255];
    return this;
  }

  /** Where the next shapes go: moved, turned about y, then tilted about z. */
  at(x = 0, y = 0, z = 0, yaw = 0, tilt = 0) {
    this.o = [x, y, z];
    const c = Math.cos(yaw), s = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
    this.m = [[c * ct, st, -s * ct], [-c * st, ct, s * st], [s, 0, c]];
    return this;
  }
  dir(v) {
    const [x, y, z] = this.m;
    return [
      x[0] * v[0] + y[0] * v[1] + z[0] * v[2],
      x[1] * v[0] + y[1] * v[1] + z[1] * v[2],
      x[2] * v[0] + y[2] * v[1] + z[2] * v[2],
    ];
  }

  vert(p, n, color = this.color, aux = this.aux) {
    const id = this.count++;
    if (id * VERTEX_BYTES === this.u.length) this.room(id * 2);
    const at = this.dir(p), m = norm(this.dir(n));
    const o = id * VERTEX_BYTES;
    for (let k = 0; k < 3; k++) {
      this.f[id * 8 + k] = at[k] + this.o[k];
      this.s[o + 12 + k] = Math.round(m[k] * 127);
    }
    for (let k = 0; k < 4; k++) {
      this.u[o + 16 + k] = clamp(color[k], 0, 255);
      this.u[o + 20 + k] = clamp(aux[k], 0, 255);
    }
    this.u[o + 28] = 255; // no bones: all of it follows the first
    return id;
  }
  /** The bones the last corner hangs on, and by how much of its weight. */
  hang(bones, weights) {
    const o = (this.count - 1) * VERTEX_BYTES;
    for (let k = 0; k < 4; k++) {
      this.u[o + 24 + k] = bones[k] ?? 0;
      this.u[o + 28 + k] = weights[k] ?? 0;
    }
  }
  tri(a, b, c) {
    if (this.corners + 3 > this.i.length) {
      const i = new Uint32Array(this.i.length * 2);
      i.set(this.i);
      this.i = i;
    }
    this.i[this.corners++] = a;
    this.i[this.corners++] = b;
    this.i[this.corners++] = c;
  }
  /** Flat, corners counter-clockwise from outside. */
  quad(a, b, c, d) {
    const n = norm(cross(sub(b, a), sub(d, a)));
    const i = [a, b, c, d].map((p) => this.vert(p, n));
    this.tri(i[0], i[1], i[2]);
    this.tri(i[0], i[2], i[3]);
  }
  face(a, b, c) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    this.tri(this.vert(a, n), this.vert(b, n), this.vert(c, n));
  }
  /** Centre of the floor, and the size. */
  box(x, y, z, w, h, d) {
    const a = x - w / 2, b = x + w / 2, e = z - d / 2, f = z + d / 2, t = y + h;
    this.quad([a, y, f], [b, y, f], [b, t, f], [a, t, f]);
    this.quad([b, y, e], [a, y, e], [a, t, e], [b, t, e]);
    this.quad([b, y, f], [b, y, e], [b, t, e], [b, t, f]);
    this.quad([a, y, e], [a, y, f], [a, t, f], [a, t, e]);
    this.quad([a, t, f], [b, t, f], [b, t, e], [a, t, e]);
    this.quad([a, y, e], [b, y, e], [b, y, f], [a, y, f]);
  }
  /** A round bar from point to point. */
  tube(points, radii, sides = 8, cap = true) {
    const rows = [];
    points.forEach((p, k) => {
      const t = norm(sub(points[Math.min(k + 1, points.length - 1)], points[Math.max(k - 1, 0)]));
      const x = norm(cross(Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], t));
      const y = cross(t, x);
      const r = Array.isArray(radii) ? radii[k] : radii;
      const row = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * TAU;
        const n = add(mul(x, Math.cos(a)), mul(y, Math.sin(a)));
        row.push(this.vert(mad(p, n, r), n));
      }
      rows.push(row);
    });
    for (let k = 1; k < rows.length; k++)
      for (let s = 0; s < sides; s++) {
        const e = (s + 1) % sides;
        this.tri(rows[k - 1][s], rows[k - 1][e], rows[k][e]);
        this.tri(rows[k - 1][s], rows[k][e], rows[k][s]);
      }
    if (cap)
      for (const [row, p, q] of [[rows[0], points[0], points[1]], [rows.at(-1), points.at(-1), points.at(-2)]]) {
        const m = this.vert(p, norm(sub(p, q)));
        for (let s = 0; s < sides; s++) this.tri(m, row[s], row[(s + 1) % sides]);
      }
  }
  ball(x, y, z, r, squash = 1, sides = 10) {
    const rows = sides / 2;
    const id = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * TAU, b = (j / rows) * Math.PI;
        const n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
        id.push(this.vert([x + n[0] * r, y + n[1] * r * squash, z + n[2] * r], n));
      }
    const w = sides + 1;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < sides; i++) {
        const k = j * w + i;
        this.tri(id[k], id[k + 1], id[k + w]);
        this.tri(id[k + 1], id[k + w + 1], id[k + w]);
      }
  }

  done() {
    return { vertices: this.u.slice(0, this.count * VERTEX_BYTES), indices: this.i.slice(0, this.corners) };
  }
}

// ---- the forest ------------------------------------------------------------

/** A spruce, one unit high: whorls of drooping boughs, the snow lying on them. */
export function spruce(seed, whorls = 11, boughs = 9) {
  const r = rng(seed);
  const b = new Builder();
  b.paint(0x4a3728, { snow: 0.1 }).tube([[0, 0, 0], [0, 0.5, 0], [0, 0.96, 0]], [0.02, 0.013, 0.003], 6);
  for (let k = 0; k < whorls; k++) {
    const t = k / (whorls - 1);
    const y = 0.13 + t * 0.8;
    const reach = 0.215 * (1 - t) ** 0.82 + 0.022;
    const n = Math.max(5, Math.round(boughs * (1 - t * 0.35)));
    for (let i = 0; i < n; i++) {
      const a = ((i + (k % 2) * 0.5 + (r() - 0.5) * 0.5) / n) * TAU;
      const l = reach * (0.78 + r() * 0.42);
      const out = [Math.cos(a), 0, Math.sin(a)];
      const side = [-out[2], 0, out[0]];
      const w = l * (0.36 + r() * 0.12);
      const sag = 0.34 + r() * 0.2;
      const load = 0.55 + r() * 0.45;
      const at = (u, v, lift) => {
        const p = mad(mad([0, y + 0.035 - sag * l * u * u - 0.03 * u + lift, 0], out, l * u), side, w * v);
        return p;
      };
      const rows = [0.06, 0.42, 0.78, 1];
      const wide = [0.25, 1, 0.72, 0.04];
      const g = 0.75 + r() * 0.5;
      const dark = [26 * g + 18, 50 * g + 22, 34 * g + 20, 0];
      const light = [214, 224, 236, 0];
      const ids = rows.map((u, j) => {
        const white = j > 0 ? load : load * 0.4;
        const top = dark.map((c, q) => lerp(c, light[q], clamp(white)));
        const rim = dark.map((c, q) => lerp(c * 0.8, light[q], clamp(white * 0.38)));
        const aux = [0, u * t * 255, 0, 110];
        const down = -0.022 - wide[j] * l * 0.2;
        const nn = norm([out[0] * 0.5, 1, out[2] * 0.5]);
        return [
          b.vert(at(u, -wide[j], down), norm(mad(nn, side, -0.9)), rim, aux),
          b.vert(at(u, 0, 0.006), nn, top, aux),
          b.vert(at(u, wide[j], down), norm(mad(nn, side, 0.9)), rim, aux),
        ];
      });
      for (let j = 1; j < ids.length; j++)
        for (const s of [0, 1]) {
          b.tri(ids[j - 1][s], ids[j - 1][s + 1], ids[j][s + 1]);
          b.tri(ids[j - 1][s], ids[j][s + 1], ids[j][s]);
        }
    }
  }
  return b.done();
}

/** The same tree from far away. */
export function spruceFar(seed) {
  const r = rng(seed);
  const b = new Builder();
  const layers = 6;
  const sides = 8;
  for (let k = 0; k < layers; k++) {
    const t = k / layers;
    const y = 0.07 + t * 0.8;
    const rad = 0.225 * (1 - t) ** 0.85 + 0.02;
    const h = 0.26 * (1 - t * 0.35);
    const tip = b.vert([0, Math.min(y + h, 1), 0], [0, 1, 0], [150, 166, 176, 0], [0, 0, 0, 60]);
    const ring = [];
    for (let i = 0; i <= sides * 2; i++) {
      const a = (i / (sides * 2)) * TAU + k;
      const q = rad * (i % 2 ? 0.62 : 0.95 + r() * 0.2);
      const n = [Math.cos(a), 0.75, Math.sin(a)];
      const white = i % 2 ? 0.1 : 0.42;
      ring.push(b.vert([Math.cos(a) * q, y - (i % 2 ? 0 : 0.035), Math.sin(a) * q], n,
        [lerp(34, 200, white), lerp(58, 212, white), lerp(46, 224, white), 0], [0, 0, 0, 60]));
    }
    for (let i = 0; i < sides * 2; i++) b.tri(tip, ring[i + 1], ring[i]);
  }
  return b.done();
}

/** A boulder, about one unit in radius, broken flat in places. */
export function boulder(seed) {
  const r = rng(seed);
  const cuts = Array.from({ length: 15 }, () => {
    const n = norm([r() - 0.5, (r() - 0.45) * 0.9, r() - 0.5]);
    return { n, d: 0.62 + r() * 0.3 };
  });
  const b = new Builder().paint(0x5b534b, { snow: 0.78 });
  const N = 22;
  const id = [];
  const pts = [];
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N * 2; i++) {
      const a = ((i % (N * 2)) / (N * 2)) * TAU, e = (j / N) * Math.PI;
      const n = [Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a)];
      let q = 1.15;
      for (const c of cuts) {
        const k = dot(n, c.n);
        if (k > 0.01) q = Math.min(q, c.d / k);
      }
      q *= 1 + 0.16 * noise2(n[0] * 2.6 + seed, n[1] * 2.6 + n[2] * 3.1) + 0.05 * noise2(n[0] * 8, n[2] * 8 + n[1] * 9);
      pts.push(mul(n, q));
    }
  const w = N * 2 + 1;
  const P = (i, j) => pts[clamp(j, 0, N) * w + ((i + N * 2) % (N * 2))];
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N * 2; i++) {
      const n = cross(sub(P(i, j + 1), P(i, j - 1)), sub(P(i + 1, j), P(i - 1, j)));
      const p = P(i, j);
      const m = len(n) > 1e-6 ? norm(n) : norm(p);
      id.push(b.vert(p, dot(m, p) < 0 ? mul(m, -1) : m));
    }
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N * 2; i++) {
      const k = j * w + i;
      b.tri(id[k], id[k + 1], id[k + w]);
      b.tri(id[k + 1], id[k + w + 1], id[k + w]);
    }
  return b.done();
}

// ---- the village -----------------------------------------------------------

/** Thick snow on a pitched roof, its edges rounded. */
function snowRoof(b, w, d, y, rise, over, thick) {
  const hw = w / 2 + over, hd = d / 2 + over;
  const drop = (rise * over) / (w / 2);
  const steps = 7;
  b.paint(0xeef3fa);
  for (const s of [-1, 1]) {
    const at = (t, z, up) => [s * hw * (1 - t), y - drop + (rise + drop) * t + up, z];
    for (let k = 0; k < steps; k++) {
      const a = k / steps, e = (k + 1) / steps;
      const ha = thick * Math.min(1, Math.sqrt(a * 5) + 0.12), he = thick * Math.min(1, Math.sqrt(e * 5) + 0.12);
      const p = [at(a, hd, ha), at(e, hd, he), at(e, -hd, he), at(a, -hd, ha)];
      s < 0 ? b.quad(p[0], p[1], p[2], p[3]) : b.quad(p[3], p[2], p[1], p[0]);
      for (const z of [-1, 1]) {
        const q = [at(a, z * hd, 0), at(e, z * hd, 0), at(e, z * hd, he), at(a, z * hd, ha)];
        s * z < 0 ? b.quad(q[0], q[1], q[2], q[3]) : b.quad(q[3], q[2], q[1], q[0]);
      }
    }
    const e = [at(0, hd, 0), at(0, -hd, 0), at(0, -hd, thick * 0.12), at(0, hd, thick * 0.12)];
    b.quad(...e);
  }
  // Boards under it.
  b.paint(0x4b3324);
  for (const s of [-1, 1]) {
    const a = [s * hw, y - drop - 0.06, hd], c = [0, y + rise - 0.06, hd];
    b.quad(a, c, [0, c[1], -hd], [s * hw, a[1], -hd]);
  }
}

export function chalet(kind) {
  const b = new Builder();
  const w = [7.2, 6.2, 8.4][kind], d = [8.4, 7.2, 8][kind];
  const floor = [2.7, 2.5, 2.8][kind];
  const stories = [2, 1, 2][kind];
  const wood = [0x6d472c, 0x8a5a36, 0x5a3a29][kind];
  const h = floor * stories + 0.7;
  const rise = w * 0.42;
  b.paint(0x8d8780, { snow: 0.05 }).box(0, -1.4, 0, w + 0.15, 2.3, d + 0.15);
  b.paint(wood);
  const top = h + 0.4;
  b.box(0, 0.8, 0, w, top - 0.8, d);
  for (const z of [1, -1]) {
    const p = [[-w / 2, top, (z * d) / 2], [w / 2, top, (z * d) / 2], [0, top + rise, (z * d) / 2]];
    z > 0 ? b.face(p[0], p[1], p[2]) : b.face(p[1], p[0], p[2]);
  }
  // Logs show as bands.
  b.paint(wood - 0x101008);
  for (let y = 1.1; y < top; y += 0.42) {
    b.box(0, y, d / 2 + 0.02, w, 0.06, 0.05);
    b.box(0, y, -d / 2 - 0.02, w, 0.06, 0.05);
    b.box(w / 2 + 0.02, y, 0, 0.05, 0.06, d);
    b.box(-w / 2 - 0.02, y, 0, 0.05, 0.06, d);
  }
  const window_ = (x, y, z, face, lit = 1) => {
    const [ww, hh] = [0.95, 1.15];
    const put = (a, c, e, q, t) => (face === 'z' ? b.box(a, c, e, q, t, 0.09) : b.box(e, c, a, 0.09, t, q));
    const s = Math.sign(z);
    b.paint(0xf3ead8);
    put(x, y - 0.1, z + s * 0.02, ww + 0.24, hh + 0.2);
    b.paint(lit ? 0xffc46b : 0x27303c, { glow: lit * 0.85, gloss: 0.6 });
    put(x, y, z + s * 0.06, ww, hh);
    b.paint(0xf3ead8);
    put(x, y, z + s * 0.09, 0.07, hh);
    put(x, y + hh * 0.52, z + s * 0.09, ww, 0.07);
    b.paint(0xf2f5fa);
    put(x, y - 0.12, z + s * 0.13, ww + 0.3, 0.1);
    b.paint(kind === 1 ? 0x2f5d50 : 0x8c2f2a);
    put(x - ww * 0.78, y - 0.05, z + s * 0.03, 0.42, hh + 0.1);
    put(x + ww * 0.78, y - 0.05, z + s * 0.03, 0.42, hh + 0.1);
  };
  for (let f = 0; f < stories; f++) {
    const y = 1.45 + f * floor;
    for (const x of [-w * 0.29, w * 0.29]) {
      window_(x, y, d / 2, 'z', 1);
      window_(x, y, -d / 2, 'z', f === 0 ? 1 : 0);
    }
    for (const z of [-d * 0.27, d * 0.27]) {
      window_(z, y, w / 2, 'x', (f + (z > 0 ? 1 : 0)) % 2 ? 1 : 0.6);
      window_(z, y, -w / 2, 'x', 1);
    }
  }
  window_(0, top + 0.35, d / 2, 'z', 1);
  b.paint(0x3d2a1e).box(0, 0.8, d / 2 + 0.04, 1.1, 2.1, 0.1);
  if (stories > 1) {
    b.paint(0x7c5535).box(0, floor + 1, d / 2 + 0.6, w * 0.96, 0.12, 1.2);
    b.box(0, floor + 1.8, d / 2 + 1.16, w * 0.96, 0.1, 0.08);
    for (let x = -w * 0.46; x <= w * 0.47; x += 0.36) b.box(x, floor + 1.1, d / 2 + 1.16, 0.12, 0.72, 0.04);
    b.paint(0xf2f5fa).box(0, floor + 1.9, d / 2 + 1.16, w * 0.96, 0.11, 0.16);
  }
  snowRoof(b, w, d, top, rise, 0.95, 0.55);
  b.paint(0x7a6f68).box(w * 0.2, top + rise * 0.3, -d * 0.2, 0.8, rise + 0.7, 0.8);
  b.paint(0xf2f5fa).box(w * 0.2, top + rise * 1.3 + 0.7, -d * 0.2, 0.95, 0.28, 0.95);
  return b.done();
}

export function church() {
  const b = new Builder();
  b.paint(0xd9d2c4).box(0, -1.5, -5, 8, 9, 15);
  for (const z of [2.5, -12.5]) b.face([-4 * Math.sign(z), 7.5, z], [4 * Math.sign(z), 7.5, z], [0, 12.2, z]);
  b.at(0, 0, -5);
  snowRoof(b, 8, 15, 7.5, 4.7, 0.6, 0.5);
  b.at().paint(0xe0d9cb).box(0, -1.5, 4.4, 4.6, 17.5, 4.6);
  b.paint(0x4d4a4d, { snow: 0.45 });
  const base = [[-2.7, 16, 7.1], [2.7, 16, 7.1], [2.7, 16, 1.7], [-2.7, 16, 1.7]];
  for (let i = 0; i < 4; i++) b.face(base[i], base[(i + 1) % 4], [0, 27, 4.4]);
  b.quad(base[3], base[2], base[1], base[0]);
  b.paint(0xd9b45a, { gloss: 0.8, glow: 0.12 }).box(0, 27, 4.4, 0.12, 1.5, 0.12);
  b.box(0, 27.8, 4.4, 0.8, 0.12, 0.12);
  b.paint(0xffc873, { glow: 0.9 });
  for (const z of [-10, -7, -4, -1]) for (const s of [-1, 1]) b.box(s * 4, 2.4, z, 0.12, 3, 0.9);
  b.box(0, 11.6, 6.72, 1.3, 1.9, 0.1);
  for (const s of [-1, 1]) b.box(s * 2.32, 11.6, 4.4, 0.1, 1.9, 1.3);
  b.paint(0x4a2f22).box(0, 0, 6.74, 1.7, 3, 0.12);
  return b.done();
}

/** The tree in the square, with its lights. */
export function litFir() {
  const base = spruce(91, 24, 19);
  const b = new Builder();
  const r = rng(5);
  const colors = [0xffc65a, 0xff8a4a, 0xffe2a0, 0xff6a55];
  for (let i = 0; i < 150; i++) {
    const t = i / 150;
    const a = t * TAU * 9;
    const q = 0.225 * (1 - t) ** 0.82 + 0.012;
    b.paint(colors[Math.floor(r() * 4)], { glow: 1 });
    b.ball(Math.cos(a) * q, 0.1 + t * 0.82, Math.sin(a) * q, 0.0052, 1, 4);
  }
  b.paint(0xffdf8a, { glow: 1 }).ball(0, 0.985, 0, 0.02, 1, 6);
  return join(base, b.done());
}

function join(a, b) {
  const n = a.vertices.length / VERTEX_BYTES;
  const vertices = new Uint8Array(a.vertices.length + b.vertices.length);
  vertices.set(a.vertices);
  vertices.set(b.vertices, a.vertices.length);
  const indices = new Uint32Array(a.indices.length + b.indices.length);
  indices.set(a.indices);
  for (let k = 0; k < b.indices.length; k++) indices[a.indices.length + k] = b.indices[k] + n;
  return { vertices, indices };
}

export function lantern() {
  const b = new Builder();
  b.paint(0x3a2c24).tube([[0, -0.6, 0], [0, 2.5, 0]], 0.055, 6);
  b.tube([[0, 2.35, 0], [0.52, 2.42, 0]], 0.03, 5);
  b.tube([[0.46, 2.42, 0], [0.46, 2.25, 0]], 0.012, 4);
  b.paint(0xffb85c, { glow: 1 }).box(0.46, 1.93, 0, 0.17, 0.26, 0.17);
  b.paint(0x2b2624).box(0.46, 1.89, 0, 0.23, 0.05, 0.23);
  b.box(0.46, 2.19, 0, 0.25, 0.06, 0.25);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(0.46 + x * 0.092, 1.93, z * 0.092, 0.025, 0.28, 0.025);
  b.paint(0xf2f5fa).ball(0, 2.52, 0, 0.09, 0.7, 6);
  b.ball(0.46, 2.26, 0, 0.13, 0.5, 6);
  return b.done();
}

/** Marks the edge of the run. */
export function piste() {
  const b = new Builder();
  b.paint(0xe2571e).tube([[0, -0.5, 0], [0, 1.75, 0]], 0.028, 6);
  b.paint(0x1f1d1f).tube([[0, 1.35, 0], [0, 1.55, 0]], 0.031, 6);
  return b.done();
}

/** Prayer flags between two poles, `span` metres apart, along x. */
export function flags(span = 13) {
  const b = new Builder();
  const r = rng(77);
  const colors = [0x2f6fb5, 0xf4f1e8, 0xc8372f, 0x3d9152, 0xf0b93a];
  b.paint(0x5d4633).tube([[0, -1, 0], [0.1, 3.4, 0]], [0.06, 0.04], 6);
  b.tube([[span, -1, 0], [span - 0.1, 3.4, 0]], [0.06, 0.04], 6);
  const sag = (x) => 3.35 - 1.25 * (1 - ((x / span) * 2 - 1) ** 2);
  for (let i = 0; i < 24; i++) {
    const a = 0.3 + (i * (span - 0.6)) / 24, e = a + (span - 0.6) / 24 - 0.09;
    const z = (r() - 0.5) * 0.22;
    const color = colors[i % 5];
    const n = [0.15, 0.1, 1];
    b.paint(color, { thin: 0.8 });
    const top = cloth(0);
    const low = cloth(1);
    const q = [
      b.vert([a, sag(a), 0], n, b.color, top), b.vert([e, sag(e), 0], n, b.color, top),
      b.vert([e, sag(e) - 0.4, z], n, b.color, low), b.vert([a, sag(a) - 0.4, z + 0.05], n, b.color, low),
    ];
    b.tri(q[0], q[2], q[1]);
    b.tri(q[0], q[3], q[2]);
  }
  return b.done();
}
const cloth = (sway) => [0, sway * 200, 0, 204];

// ---- the lift --------------------------------------------------------------

export function pylon() {
  const b = new Builder();
  b.paint(0x59636b, { snow: 0.12, gloss: 0.2 }).tube([[0, -3, 0], [0, 12, 0]], [0.34, 0.22], 10);
  b.box(0, 11.7, 0, 5.2, 0.3, 0.34);
  for (const x of [-2.4, 2.4]) {
    b.box(x, 11.35, 0, 0.16, 0.4, 2);
    b.paint(0x2c3034);
    for (const z of [-0.8, -0.27, 0.27, 0.8]) b.box(x, 11.62, z, 0.2, 0.34, 0.34);
    b.paint(0x59636b, { snow: 0.12, gloss: 0.2 });
  }
  b.paint(0xf2f5fa).box(0, 12, 0, 5.2, 0.16, 0.4);
  return b.done();
}

/** A seat for two that hangs from the rope at its origin; it faces up the hill, +z. */
export function chair() {
  const b = new Builder();
  const steel = 0x434b52;
  b.paint(steel, { gloss: 0.4 }).tube([[0, 0.1, 0], [0, -0.5, -0.12], [0, -1.3, -0.42], [0, -1.55, -0.42]], 0.035, 6);
  b.tube([[-0.62, -1.55, -0.42], [0.62, -1.55, -0.42]], 0.03, 6);
  for (const x of [-0.62, 0.62]) {
    b.tube([[x, -1.55, -0.42], [x, -2.35, -0.38], [x, -2.45, 0.1]], 0.026, 6);
    b.tube([[x, -2.02, -0.4], [x, -2.02, 0.04]], 0.024, 5);
  }
  b.paint(0xa8442c);
  b.box(0, -2.46, -0.14, 1.2, 0.07, 0.5);
  b.box(0, -2.38, -0.42, 1.2, 0.58, 0.06);
  return b.done();
}

export function station() {
  const b = new Builder();
  b.paint(0x8d8780, { snow: 0.05 }).box(0, -2, 0, 9, 2.6, 11);
  b.paint(0x6d472c);
  for (const x of [-4.2, 4.2]) for (const z of [-5, 0, 5]) b.box(x, 0.6, z, 0.4, 4.6, 0.4);
  b.box(-4.25, 0.6, 0, 0.12, 1.2, 10);
  b.box(4.25, 0.6, 0, 0.12, 1.2, 10);
  b.paint(0x3a4147, { gloss: 0.3 }).box(0, 4.3, 0, 1, 0.6, 4);
  const wheel = Array.from({ length: 25 }, (_, i) => [Math.cos((i / 24) * TAU) * 2.4, 4.1, Math.sin((i / 24) * TAU) * 2.4]);
  b.tube(wheel, 0.12, 6, false);
  for (let i = 0; i < 3; i++) b.tube([wheel[i * 4], wheel[i * 4 + 12]], 0.05, 5);
  b.paint(0xffc873, { glow: 0.9 }).box(0, 3.5, 4.6, 0.5, 0.3, 0.5);
  snowRoof(b, 9, 11, 5.3, 2.2, 0.8, 0.5);
  return b.done();
}

export function board() {
  const b = new Builder();
  const N = 60, M = 12, L = 0.78;
  const shape = (u) => {
    const a = Math.abs(u);
    const w = (0.148 - 0.022 * Math.cos(u * Math.PI)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (a - 0.8) / 0.2) ** 2.4));
    return [w, 0.13 * Math.max(0, (a - 0.76) / 0.24) ** 2];
  };
  for (const s of [1, -1]) {
    const id = [];
    for (let i = 0; i <= N; i++)
      for (let j = 0; j <= M; j++) {
        const u = (i / N) * 2 - 1, v = (j / M) * 2 - 1;
        const [w, y] = shape(u);
        // On top a wave from nose to tail, below one broad stripe that shows in the air.
        const wave = v * 0.5 - Math.sin(u * 7) * 0.22;
        const c = s > 0 ? (wave > 0.12 ? 0xff6b4a : wave > -0.06 ? 0xfaf3e4 : 0x123c4f) : Math.abs(u * 1.2 - v * 0.3) < 0.34 ? 0xfaf3e4 : 0xff6b4a;
        id.push(b.vert([u * L, y + (s > 0 ? 0.018 : 0), v * w], [-u * Math.max(0, Math.abs(u) - 0.76), s, 0], [...hex(c), 0], [0, 0, 120, 0]));
      }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < M; j++) {
        const k = i * (M + 1) + j;
        const q = [id[k], id[k + 1], id[k + M + 2], id[k + M + 1]];
        if (s > 0) q.reverse();
        b.tri(q[0], q[2], q[1]);
        b.tri(q[0], q[3], q[2]);
      }
  }
  b.paint(0x25262b);
  for (const x of [-0.25, 0.25]) b.box(x, 0.018, 0, 0.13, 0.03, 0.24);
  return b.done();
}

// ---- soft bodies: a distance field, wrapped in a skin --------------------

const segment = (p, a, b) => {
  const ab = sub(b, a);
  const t = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1));
  return [len(sub(p, mad(a, ab, t))), t];
};
/** How far a point is from a shape. Asked millions of times, so it makes no arrays. */
function distance(x, y, z, s) {
  const { a, e } = s;
  if (e) {
    // An ellipsoid, near enough.
    const vx = (x - a[0]) / e[0], vy = (y - a[1]) / e[1], vz = (z - a[2]) / e[2];
    const k0 = Math.sqrt(vx * vx + vy * vy + vz * vz);
    const wx = vx / e[0], wy = vy / e[1], wz = vz / e[2];
    const k1 = Math.sqrt(wx * wx + wy * wy + wz * wz);
    return k1 > 1e-6 ? (k0 * (k0 - 1)) / k1 : -Math.min(e[0], e[1], e[2]);
  }
  const { b } = s;
  const f = s.flat ?? 1;
  const px = x - a[0], py = y - a[1], pz = (z - a[2]) / f;
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1));
  const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t;
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - lerp(s.r[0], s.r[1], t)) * Math.min(1, f + 0.1);
}

/**
 * Wraps shapes in one smooth skin (surface nets) and hangs it on bones.
 * shape: {a, b, r:[from, to], flat} or {a, e:[x, y, z]}, with color, aux, soft, bones it may follow
 * bones: [from, to] in the pose the shapes are drawn in
 */
export function skin(shapes, bones, box, cell, colorAt) {
  const [lo, hi] = box;
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1);
  const field = new Float32Array(n[0] * n[1] * n[2]);
  const soft = (x, y, z) => {
    let d = 1e3;
    for (const s of shapes) {
      const e = distance(x, y, z, s);
      const k = s.soft ?? 0.03;
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  };
  let o = 0;
  for (let z = 0; z < n[2]; z++)
    for (let y = 0; y < n[1]; y++)
      for (let x = 0; x < n[0]; x++) field[o++] = soft(lo[0] + x * cell, lo[1] + y * cell, lo[2] + z * cell);

  const b = new Builder();
  const map = new Int32Array(field.length).fill(-1);
  const step = [1, n[0], n[0] * n[1]];
  for (let z = 0; z < n[2] - 1; z++)
    for (let y = 0; y < n[1] - 1; y++)
      for (let x = 0; x < n[0] - 1; x++) {
        const i = x + y * step[1] + z * step[2];
        // Most cells lie wholly inside or outside, and need no more than this.
        const inside = field[i] < 0;
        if (
          inside === field[i + 1] < 0 && inside === field[i + step[1]] < 0 && inside === field[i + step[1] + 1] < 0 && inside === field[i + step[2]] < 0 &&
          inside === field[i + step[2] + 1] < 0 && inside === field[i + step[2] + step[1]] < 0 && inside === field[i + step[2] + step[1] + 1] < 0
        ) continue;
        let hits = 0;
        const at = [0, 0, 0];
        for (let e = 0; e < 12; e++) {
          const ax = e >> 2;
          const u = (ax + 1) % 3, v = (ax + 2) % 3;
          const c = [0, 0, 0];
          c[u] = e & 1;
          c[v] = (e >> 1) & 1;
          const j = i + c[0] + c[1] * step[1] + c[2] * step[2];
          const f0 = field[j], f1 = field[j + step[ax]];
          if (f0 < 0 === f1 < 0) continue;
          c[ax] = f0 / (f0 - f1);
          for (let k = 0; k < 3; k++) at[k] += c[k];
          hits++;
        }
        if (!hits) continue;
        const p = [lo[0] + (x + at[0] / hits) * cell, lo[1] + (y + at[1] / hits) * cell, lo[2] + (z + at[2] / hits) * cell];
        const h = 0.006;
        const [px, py, pz] = p;
        const grad = norm([
          soft(px + h, py, pz) - soft(px - h, py, pz), soft(px, py + h, pz) - soft(px, py - h, pz), soft(px, py, pz + h) - soft(px, py, pz - h),
        ]);
        let best = shapes[0], bd = 1e9;
        for (const s of shapes) {
          const d = distance(p[0], p[1], p[2], s) - (s.over ?? 0);
          if (d < bd) [bd, best] = [d, s];
        }
        map[i] = b.vert(p, grad, colorAt?.(p, best) ?? [...hex(best.color), 0], (best.aux ?? [0, 0, 0.06, 0.15]).map((v) => v * 255));
        const allowed = best.bones;
        const ds = allowed.map((k) => [k, segment(p, bones[k][0], bones[k][1])[0]]).sort((q, r) => q[1] - r[1]).slice(0, 4);
        const wide = best.blend ?? 0.07;
        const ws = ds.map(([, d]) => Math.max(0, 1 - (d - ds[0][1]) / wide) ** 2);
        const sum = ws.reduce((q, r) => q + r, 0);
        const bytes = ws.map((v) => Math.round((v / sum) * 255));
        bytes[0] += 255 - bytes.reduce((q, r) => q + r, 0);
        b.hang(ds.map(([k]) => k), bytes);
      }
  for (let z = 1; z < n[2] - 1; z++)
    for (let y = 1; y < n[1] - 1; y++)
      for (let x = 1; x < n[0] - 1; x++) {
        const i = x + y * step[1] + z * step[2];
        for (let ax = 0; ax < 3; ax++) {
          const inside = field[i] < 0;
          if (inside === field[i + step[ax]] < 0) continue;
          const u = step[(ax + 1) % 3], v = step[(ax + 2) % 3];
          const q = [map[i], map[i - u], map[i - u - v], map[i - v]];
          if (q.includes(-1)) continue;
          if (!inside) q.reverse();
          b.tri(q[0], q[1], q[2]);
          b.tri(q[0], q[2], q[3]);
        }
      }
  return b.done();
}

// ---- the mountains round about --------------------------------------------

export function ringMesh() {
  const around = 720, out = 26;
  const pos = [];
  const height = (a, r) => {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    let h = 0, amp = 1, f = 1 / 2300, w = 1;
    for (let i = 0; i < 6; i++) {
      let n = 1 - Math.abs(noise2(x * f + 40, z * f + 9));
      n = n * n * w;
      w = clamp(n * 1.7);
      h += n * amp;
      amp *= 0.5;
      f *= 2.1;
    }
    const body = Math.sin(Math.PI * clamp((r - 4200) / 7200)) ** 0.7;
    const group = clamp(0.62 + noise2(Math.cos(a) * 2.2 + 5, Math.sin(a) * 2.2) * 0.95, 0.12, 1.25);
    return (h * 0.95 - 0.62) * 640 * body * group - 1150 * clamp((6300 - r) / 2100) ** 1.5;
  };
  for (let j = 0; j <= out; j++)
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * TAU, r = 4200 + (j / out) * 7200;
      pos.push([Math.cos(a) * r, height(a, r), Math.sin(a) * r]);
    }
  const w = around + 1;
  const v = new Float32Array(pos.length * 6);
  const idx = [];
  for (let j = 0; j <= out; j++)
    for (let i = 0; i <= around; i++) {
      const k = j * w + i;
      const l = pos[j * w + ((i + around - 1) % around)], r = pos[j * w + ((i + 1) % around)];
      const d = pos[Math.max(0, j - 1) * w + i], u = pos[Math.min(out, j + 1) * w + i];
      let n = norm(cross(sub(u, d), sub(r, l)));
      if (n[1] < 0) n = mul(n, -1);
      v.set(pos[k], k * 6);
      v.set(n, k * 6 + 3);
      if (i < around && j < out) idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
    }
  return { vertices: v, indices: new Uint32Array(idx) };
}

// ---- textures --------------------------------------------------------------

/** Gradient in rg, cloudy noise in b, white noise in a. */
export function noiseImage(size = 512) {
  const h = new Float32Array(size * size);
  let lo = 1e9, hi = -1e9;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let s = 0, a = 0.5, p = 8;
      for (let o = 0; o < 6; o++) {
        s += a * noise2((x / size) * p, (y / size) * p, p);
        p *= 2;
        a *= 0.52;
      }
      h[y * size + x] = s;
      lo = Math.min(lo, s);
      hi = Math.max(hi, s);
    }
  const r = rng(3);
  const out = new Uint8Array(size * size * 4);
  const m = size - 1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = (i, j) => h[((y + j) & m) * size + ((x + i) & m)];
      const o = (y * size + x) * 4;
      out[o] = clamp(127.5 + (at(1, 0) - at(-1, 0)) * 1400, 0, 255);
      out[o + 1] = clamp(127.5 + (at(0, 1) - at(0, -1)) * 1400, 0, 255);
      out[o + 2] = clamp(((at(0, 0) - lo) / (hi - lo)) * 255, 0, 255);
      out[o + 3] = r() * 255;
    }
  return out;
}

export function puffImage(size = 64) {
  const out = new Uint8Array(size ** 3);
  let o = 0;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let s = 0, a = 0.5, p = 4;
        for (let i = 0; i < 4; i++) {
          s += a * noise3((x / size) * p, (y / size) * p, (z / size) * p, p);
          p *= 2;
          a *= 0.5;
        }
        out[o++] = clamp((s / 0.9375 - 0.5) * 1.7 + 0.5) * 255;
      }
  return out;
}
