// Builds geometry in code: boxes, tubes, lathes, lofts and smooth shapes from distance fields.
import { STRIDE } from './gl.js';
import { rgb } from './plan.js';
import { transform, cross3, norm3, sub3 } from './math.js';
import T from '../design/tokens.json' with { type: 'json' };

// Material numbers, shared with the shader.
export const M = Object.fromEntries(Object.entries(T.materials).map(([k, v]) => [k, v.id]));

export class Builder {
  constructor(cap = 1024) {
    this.buf = new ArrayBuffer(cap * STRIDE);
    this.f = new Float32Array(this.buf); this.i8 = new Int8Array(this.buf); this.u8 = new Uint8Array(this.buf);
    this.idx = new Uint32Array(cap * 2);
    this.vc = 0; this.ic = 0; this.room = cap;
    this.c = [200, 200, 200, 255]; this.m = 0; this.xf = null;
  }
  color(c, mat = this.m) {
    const k = typeof c === 'string' ? rgb(c) : c;
    this.c = [k[0] * 255, k[1] * 255, k[2] * 255, 255].map((v) => Math.max(0, Math.min(255, v)));
    this.m = mat;
    return this;
  }
  at(m) { this.xf = m; return this; }
  vert(x, y, z, nx, ny, nz, u = 0, v = 0) {
    if (this.vc === this.room) this.grow();
    if (this.xf) {
      const m = this.xf, p = transform(m, [x, y, z]), n = transform(m, [nx, ny, nz], 0);
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      x = p[0]; y = p[1]; z = p[2]; nx = n[0] / l; ny = n[1] / l; nz = n[2] / l;
    }
    const o = this.vc * 7, b = this.vc * STRIDE;
    this.f[o] = x; this.f[o + 1] = y; this.f[o + 2] = z;
    this.i8[b + 12] = nx * 127; this.i8[b + 13] = ny * 127; this.i8[b + 14] = nz * 127; this.u8[b + 15] = this.m;
    this.u8[b + 16] = this.c[0]; this.u8[b + 17] = this.c[1]; this.u8[b + 18] = this.c[2]; this.u8[b + 19] = this.c[3];
    this.f[o + 5] = u; this.f[o + 6] = v;
    return this.vc++;
  }
  grow() {
    this.room *= 2;
    const old = this.u8;
    this.buf = new ArrayBuffer(this.room * STRIDE);
    this.f = new Float32Array(this.buf); this.i8 = new Int8Array(this.buf); this.u8 = new Uint8Array(this.buf);
    this.u8.set(old);
  }
  /** Add everything another builder holds. */
  append(o) {
    while (this.room < this.vc + o.vc) this.grow();
    this.u8.set(o.vertexBytes(), this.vc * STRIDE); const first = this.vc; this.vc += o.vc;
    for (let i = 0; i < o.ic; i += 3) this.tri(first + o.idx[i], first + o.idx[i + 1], first + o.idx[i + 2]);
  }
  tri(a, b, c) {
    if (this.ic + 3 > this.idx.length) { const d = new Uint32Array(this.idx.length * 2); d.set(this.idx); this.idx = d; }
    this.idx[this.ic++] = a; this.idx[this.ic++] = b; this.idx[this.ic++] = c;
  }
  vertexBytes() { return new Uint8Array(this.buf, 0, this.vc * STRIDE); }
  indexBytes() { return this.idx.subarray(0, this.ic); }

  /** Four corners in order; the normal follows their winding unless given. */
  quad(a, b, c, d, uv = [0, 0, 1, 0, 1, 1, 0, 1], n = null) {
    n ||= norm3(cross3(sub3(b, a), sub3(c, a)));
    const i = this.vert(...a, ...n, uv[0], uv[1]);
    this.vert(...b, ...n, uv[2], uv[3]); this.vert(...c, ...n, uv[4], uv[5]); this.vert(...d, ...n, uv[6], uv[7]);
    this.tri(i, i + 1, i + 2); this.tri(i, i + 2, i + 3);
    return this;
  }
  /** Box by centre and size, turned by yaw, or placed on axes (dx, dz). */
  box(cx, cy, cz, sx, sy, sz, ax = 1, az = 0, skip = 0) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, bx = -az, bz = ax;
    const p = (i, j, k) => [cx + ax * i * hx + bx * k * hz, cy + j * hy, cz + az * i * hx + bz * k * hz];
    this.quad(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1));
    this.quad(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1));
    this.quad(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1));
    this.quad(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1));
    this.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1));
    if (!skip) this.quad(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1));
    return this;
  }
  /** Tube along points, with one radius or one per point. */
  tube(pts, radius, sides = 8, caps = true) {
    const rad = (i) => (Array.isArray(radius) ? radius[i] : radius), first = this.vc, n = pts.length;
    let side = null;
    for (let i = 0; i < n; i++) {
      const d = norm3(sub3(pts[Math.min(i + 1, n - 1)], pts[Math.max(i - 1, 0)]));
      if (!side) side = norm3(cross3(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const up = norm3(cross3(side, d));
      side = norm3(cross3(d, up));
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = rad(i);
        const nx = side[0] * c + up[0] * s, ny = side[1] * c + up[1] * s, nz = side[2] * c + up[2] * s;
        this.vert(pts[i][0] + nx * r, pts[i][1] + ny * r, pts[i][2] + nz * r, nx, ny, nz, k / sides, i / (n - 1));
      }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
      const a = first + i * (sides + 1) + k, b = a + sides + 1;
      this.tri(a, a + 1, b); this.tri(a + 1, b + 1, b);
    }
    if (caps) for (const [i, s] of [[0, -1], [n - 1, 1]]) {
      const d = norm3(sub3(pts[Math.min(i + 1, n - 1)], pts[Math.max(i - 1, 0)])).map((v) => v * s);
      const c = this.vert(...pts[i], ...d), ring = first + i * (sides + 1);
      const base = this.vc;
      for (let k = 0; k <= sides; k++) { const o = (ring + k) * 7, had = this.xf; this.xf = null; this.vert(this.f[o], this.f[o + 1], this.f[o + 2], ...(had ? transform(had, d, 0).slice(0, 3) : d)); this.xf = had; }
      for (let k = 0; k < sides; k++) this.tri(c, base + k, base + k + 1);
    }
    return this;
  }
  /** Turn a profile of [radius, height] round the y axis at (cx, cy, cz). */
  lathe(cx, cy, cz, profile, sides = 16) {
    const first = this.vc, n = profile.length;
    for (let i = 0; i < n; i++) {
      const a = profile[Math.max(i - 1, 0)], b = profile[Math.min(i + 1, n - 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nr = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
        this.vert(cx + c * profile[i][0], cy + profile[i][1], cz + s * profile[i][0], c * nr, ny, s * nr, k / sides, i / (n - 1));
      }
    }
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
      const a = first + i * (sides + 1) + k, b = a + sides + 1;
      this.tri(a, b, a + 1); this.tri(a + 1, b, b + 1);
    }
    return this;
  }
  cylinder(cx, cy, cz, r, h, sides = 12) { return this.lathe(cx, cy, cz, [[0, 0], [r, 0], [r, 0], [r, h], [r, h], [0, h]], sides); }
  sphere(cx, cy, cz, rx, ry = rx, sides = 12) {
    const p = [], n = Math.max(5, sides >> 1);
    for (let i = 0; i <= n; i++) { const a = (i / n - 0.5) * Math.PI; p.push([Math.cos(a) * rx, Math.sin(a) * ry]); }
    return this.lathe(cx, cy, cz, p, sides);
  }
  /** Flat polygon of {x, z} facing up. */
  cap(poly, tris, y, uvOf = (p) => [p.x, p.z]) {
    const first = this.vc;
    for (const p of poly) this.vert(p.x, y, p.z, 0, 1, 0, ...uvOf(p));
    for (let i = 0; i < tris.length; i += 3) this.tri(first + tris[i], first + tris[i + 2], first + tris[i + 1]);
    return this;
  }
}

// ---------------------------------------------------------------- shapes from distance fields

export const blend = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; };

/** Distance to a capsule whose radius changes from ra to rb. */
export function capsule(p, a, b, ra, rb = ra) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
  const h = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1)));
  return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h);
}
export function ellipsoid(p, c, r) {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2], k = Math.hypot(x, y, z);
  return (k - 1) * Math.min(r[0], r[1], r[2]);
}

/**
 * Surface nets: one vertex per cell that the surface crosses.
 * parts: [{ d: p => distance, k: blend radius, mat, color, uv }]; the nearest part gives the material.
 */
export function sculpt(b, parts, lo, hi, step) {
  const nx = Math.ceil((hi[0] - lo[0]) / step) + 1, ny = Math.ceil((hi[1] - lo[1]) / step) + 1, nz = Math.ceil((hi[2] - lo[2]) / step) + 1;
  const field = (p, list = parts) => { let d = 1e9; for (const s of list) d = s.k && d < 1e8 ? blend(d, s.d(p), s.k) : Math.min(d, s.d(p)); return d; };
  const at = (i, j, k) => i + nx * (j + ny * k), val = new Float32Array(nx * ny * nz), id = new Int32Array(nx * ny * nz).fill(-1);
  // Parts too far away to touch or blend with the surface inside a block are left out of it.
  // A block whose centre is further from the surface than its own corners holds no surface, so one sample settles it.
  const B = 5, reach = step * (Math.sqrt(3) * (B - 1) / 2 + 1) * 1.3, soft = 2 * Math.max(0.01, ...parts.map((s) => (s.k || 0) + (s.pri || 0))), local = new Map(), key = (i, j, k) => (i / B | 0) + 1000 * ((j / B | 0) + 1000 * (k / B | 0));
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const m = [lo[0] + (i0 + 2) * step, lo[1] + (j0 + 2) * step, lo[2] + (k0 + 2) * step], mid = field(m), skip = Math.abs(mid) > reach, list = skip ? null : parts.filter((s) => s.d(m) < mid + 2 * reach + soft);
    if (list) local.set(key(i0, j0, k0), list);
    for (let k = k0; k < k0 + B && k < nz; k++) for (let j = j0; j < j0 + B && j < ny; j++) for (let i = i0; i < i0 + B && i < nx; i++) val[at(i, j, k)] = skip ? mid : field([lo[0] + i * step, lo[1] + j * step, lo[2] + k * step], list);
  }
  const v = new Float64Array(8);
  const e = step * 0.5;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, n = 0, below = 0;
    for (let c = 0; c < 8; c++) { v[c] = val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]; if (v[c] < 0) below++; }
    if (below === 0 || below === 8) continue;
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      const q = a | bit;
      if (q === a || (v[a] < 0) === (v[q] < 0)) continue;
      const t = v[a] / (v[a] - v[q]);
      sx += (a & 1) + (bit === 1 ? t : 0); sy += ((a >> 1) & 1) + (bit === 2 ? t : 0); sz += (a >> 2) + (bit === 4 ? t : 0); n++;
    }
    const p = [lo[0] + (i + sx / n) * step, lo[1] + (j + sy / n) * step, lo[2] + (k + sz / n) * step];
    const list = local.get(key(i, j, k)) || parts, g = norm3([field([p[0] + e, p[1], p[2]], list) - field([p[0] - e, p[1], p[2]], list), field([p[0], p[1] + e, p[2]], list) - field([p[0], p[1] - e, p[2]], list), field([p[0], p[1], p[2] + e], list) - field([p[0], p[1], p[2] - e], list)]);
    let near = list[0], best = 1e9;
    for (const s of list) { const d = s.d(p) - (s.pri || 0); if (d < best) { best = d; near = s; } }
    b.color(near.color, near.mat);
    id[at(i, j, k)] = b.vert(...p, ...g, near.uv ? near.uv[0] : 0, near.uv ? near.uv[1] : 0);
  }
  const face = (a, q, c, d, flip) => { if (a < 0 || q < 0 || c < 0 || d < 0) return; if (flip) { b.tri(q, a, c); b.tri(c, a, d); } else { b.tri(c, a, q); b.tri(d, a, c); } }; // the first corner gives the material
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = val[at(i, j, k)] < 0;
    if (v !== val[at(i + 1, j, k)] < 0) face(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !v);
    if (v !== val[at(i, j + 1, k)] < 0) face(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !v);
    if (v !== val[at(i, j, k + 1)] < 0) face(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !v);
  }
  return b;
}
