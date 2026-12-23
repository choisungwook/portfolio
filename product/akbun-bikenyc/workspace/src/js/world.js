// Meshes that exist for the whole city at once: walls, ground, road paint, far shores, bridges, landmarks.
import { Builder, M } from './mesh.js';
import { area, bounds, inset, inside, triangulate, roundCorners, centroid } from './geo.js';
import { STYLE, LANDS, BRIDGES, S, fromLatLon } from './city.js';
import { rgb, WATERS, inWater, parkDrive, FLOOR } from './plan.js';
import { rng, lerp, clamp, TAU } from './math.js';

export const KERB = 0.15;
const WALL_STRIDE = 36, PART = 2e5; // bytes in a corner of a wall, and corners sent to the card at a time

for (const l of LANDS) if (area(l.poly) < 0) l.poly.reverse(); // the triangulator expects positive area

/** Bridge decks rise from the street, level out over the river, and come down again. */
export const SPANS = BRIDGES.map((b) => {
  const a = { x: b.a[0], z: -b.a[1] }, c = { x: b.b[0], z: -b.b[1] }, len = Math.hypot(c.x - a.x, c.z - a.z);
  return { ...b, p: a, q: c, len, dx: (c.x - a.x) / len, dz: (c.z - a.z) / len, half: b.style === 'stone' ? 6.5 : 12,
    deck: (t) => 41 * Math.min(1, Math.sin(clamp(t) * Math.PI) ** 0.9 * 1.06) };
});

class Walls {
  constructor(cap) { this.buf = new ArrayBuffer(cap * WALL_STRIDE); this.map(); this.cap = cap; this.v = 0; this.idx = new Uint32Array(cap * 2); this.i = 0; }
  map() { this.f = new Float32Array(this.buf); this.u16 = new Uint16Array(this.buf); this.i16 = new Int16Array(this.buf); this.u8 = new Uint8Array(this.buf); }
  vert(x, y, z, s, len, y0, y1, c, seed, style, flags, nx, nz) {
    if (this.v === this.cap) { this.cap *= 2; const old = this.u8; this.buf = new ArrayBuffer(this.cap * WALL_STRIDE); this.map(); this.u8.set(old); }
    const o = this.v * 9, b = this.v * WALL_STRIDE;
    this.f[o] = x; this.f[o + 1] = y; this.f[o + 2] = z; this.f[o + 3] = s; this.f[o + 4] = len;
    this.u16[o * 2 + 10] = Math.round(y0 * 10); this.u16[o * 2 + 11] = Math.round(y1 * 10);
    this.u8[b + 24] = c[0] * 255; this.u8[b + 25] = c[1] * 255; this.u8[b + 26] = c[2] * 255; this.u8[b + 27] = seed;
    this.u8[b + 28] = style; this.u8[b + 29] = flags;
    this.i16[o * 2 + 16] = nx * 32767; this.i16[o * 2 + 17] = nz * 32767;
    return this.v++;
  }
  tri(a, b, c) { if (this.i + 3 > this.idx.length) { const d = new Uint32Array(this.idx.length * 2); d.set(this.idx); this.idx = d; } this.idx[this.i++] = a; this.idx[this.i++] = b; this.idx[this.i++] = c; }
  /** Walls and roof of one polygon. The roof sits below the wall top, which leaves a parapet. */
  prism(poly, y0, y1, color, seed, style, shop, { allFront = false, parapet = 0.9, roofColor = color } = {}) {
    y0 = Math.round(y0 * 10) / 10; y1 = Math.round(y1 * 10) / 10;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length], len = Math.hypot(q.x - p.x, q.z - p.z);
      const nx = (q.z - p.z) / len, nz = -(q.x - p.x) / len, front = allFront || p.t !== -1, fl = (front ? 1 : 0) | (shop && front ? 2 : 0);
      const a = this.vert(p.x, y0, p.z, 0, len, y0, y1, color, seed, style, fl, nx, nz);
      this.vert(p.x, y1, p.z, 0, len, y0, y1, color, seed, style, fl, nx, nz); this.vert(q.x, y1, q.z, len, len, y0, y1, color, seed, style, fl, nx, nz); this.vert(q.x, y0, q.z, len, len, y0, y1, color, seed, style, fl, nx, nz);
      this.tri(a, a + 1, a + 2); this.tri(a, a + 2, a + 3);
    }
    const first = this.v;
    for (const p of poly) this.vert(p.x, y1 - parapet, p.z, 0, 0, y0, y1, roofColor, seed, style, 4, 0, 0);
    for (let i = 1; i + 1 < poly.length; i++) this.tri(first, first + i + 1, first + i);
  }
}
const square = (x, z, w, d, turn = 0, t = -1) => [[-w, -d], [w, -d], [w, d], [-w, d]].map(([i, j]) => ({ x: x + (i * Math.cos(turn) - j * Math.sin(turn)) / 2, z: z + (i * Math.sin(turn) + j * Math.cos(turn)) / 2, t }));
const round = (x, z, r, n = 10) => Array.from({ length: n }, (_, i) => ({ x: x + Math.cos((i / n) * TAU) * r, z: z + Math.sin((i / n) * TAU) * r, t: -1 }));

/** Stair heads and water tanks: what a roofline needs to read from a distance. */
function rooftop(w, b, r) {
  const top = b.tiers[b.tiers.length - 1], y = top.y1 - 0.9, c = centroid(top.poly), size = Math.abs(area(top.poly)), k = bounds(top.poly), spread = Math.min(k.x1 - k.x0, k.z1 - k.z0) * 0.22;
  const spot = () => [c.x + r.range(-spread, spread), c.z + r.range(-spread, spread)], P = STYLE.PLAIN, e = top.poly[0], f = top.poly[1], turn = Math.atan2(f.z - e.z, f.x - e.x), flat = { parapet: 0 };
  if (b.floors > 14 && size > 200) { w.prism(square(c.x, c.z, Math.sqrt(size) * 0.45, Math.sqrt(size) * 0.4, turn), y, y + 5, b.color.map((v) => v * 0.75), b.seed, P, false, { parapet: 0.4 }); return; }
  if (size > 60 && r() < 0.4) { const [x, z] = spot(); w.prism(square(x, z, 2.6, 3.6, turn), y, y + 2.7, b.style === STYLE.GLASS ? [0.5, 0.52, 0.54] : b.color.map((v) => v * 0.8), b.seed, P, false, flat); }
  if (b.floors >= 5 && b.style !== STYLE.GLASS && size > 110 && r() < 0.2) {
    const [x, z] = spot(), base = y + 2.6, tip = round(x, z, 1.95, 8);
    w.prism(square(x, z, 1.7, 1.7, turn), y, base, [0.13, 0.12, 0.12], 0, P, false, flat);
    w.prism(round(x, z, 1.75, 8), base, base + 3.5, [0.3 + r() * 0.12, 0.22, 0.16], b.seed, P, false, flat);
    const n = w.v; for (const p of tip) w.vert(p.x, base + 3.4, p.z, 0, 1, 0, 0, [0.26, 0.24, 0.22], 0, P, 4, 0, 0);
    w.vert(x, base + 4.6, z, 1, 1, 0, 0, [0.26, 0.24, 0.22], 0, P, 4, 0, 0); for (let i = 0; i < 8; i++) w.tri(n + i, n + ((i + 1) % 8), n + 8);
  }
}

/** Low blocks and clusters of towers on the far shores. */
function farBuildings() {
  const out = [], r = rng(404);
  for (const land of LANDS) {
    const all = bounds(land.poly), c = Math.cos(land.turn), s = Math.sin(land.turn), box = { x0: Math.max(all.x0, -5200), x1: Math.min(all.x1, 5600), z0: Math.max(all.z0, -18500), z1: Math.min(all.z1, 6200) };
    const peaks = land.towers.map(([lat, lon, rad, fl]) => { const [u, v] = fromLatLon(lat, lon); return { x: u, z: -v, rad, fl }; });
    if (land.green) continue;
    const step = 62;
    for (let i = -220; i < 220; i++) for (let j = -220; j < 220; j++) {
      const lx = i * step, lz = j * step, x = (box.x0 + box.x1) / 2 + lx * c - lz * s, z = (box.z0 + box.z1) / 2 + lx * s + lz * c;
      if (x < -5200 || x > 5600 || z > 6200 || z < -18500) continue;
      const shore = Math.max(0, Math.abs(x) - 2400), keep = shore < 1500 ? 0.9 : 0.42;
      if (r() > keep || !inside(land.poly, x, z)) continue;
      let floors = r.range(2, 5), style = r() < 0.6 ? STYLE.TENEMENT : STYLE.SLAB;
      for (const p of peaks) { const g = Math.exp(-(((x - p.x) ** 2 + (z - p.z) ** 2) / p.rad ** 2)); if (r() < g * 0.75) { floors = p.fl * g * r.range(0.35, 1.1) + 4; style = r() < 0.6 ? STYLE.GLASS : STYLE.SLAB; } }
      const tall = floors > 10, w = tall ? r.range(20, 32) : r.range(24, 46), d = tall ? r.range(20, 30) : r.range(14, 26);
      const h = Math.round(floors) * FLOOR[style] + 5;
      out.push({ poly: square(x + r.range(-8, 8), z + r.range(-8, 8), w, d, land.turn, -3), y1: h, style, color: rgb(style === STYLE.GLASS ? r.pick(['9db3c1', '86a0b0', 'b5c4c6']) : r.pick(['a8674f', 'b9a48a', '8f5a47', 'c7bda9', 'd2cabb', '9a8a78'])), seed: r.int(255) });
    }
  }
  return out;
}

/**
 * All walls and roofs, in map cells. Each cell lists its buildings first and its rooftop clutter after
 * them, so that the clutter can be left out beyond a few hundred metres. The cells are handed over in
 * parts that share one piece of memory, because a phone closes a page that holds the whole city twice.
 */
export function* buildWalls(city, size = PART) {
  const cell = 420, buckets = new Map(), far = farBuildings();
  const put = (x, z, item) => { const k = `${Math.floor(x / cell)},${Math.floor(z / cell)}`; if (buckets.has(k)) buckets.get(k).push(item); else buckets.set(k, [item]); };
  for (const b of city.buildings) put(b.poly[0].x, b.poly[0].z, b);
  for (const f of far) put(f.poly[0].x, f.poly[0].z, f);
  const w = new Walls(size * 1.25), part = () => ({ bytes: new Uint8Array(w.buf, 0, w.v * WALL_STRIDE), index: w.idx.subarray(0, w.i), chunks }); let chunks = [];
  for (const list of buckets.values()) {
    const start = w.i, box = [Infinity, -3, Infinity, -Infinity, 0, -Infinity];
    for (const b of list) {
      if (b.tiers) for (const t of b.tiers) w.prism(t.poly, t.y0, t.y1, t.color || b.color, b.seed, t.style ?? b.style, b.shop && t.y0 === 0, { allFront: t.y1 > 44 });
      else w.prism(b.poly, 0, b.y1, b.color, b.seed, b.style, false, {});
      for (const p of b.poly) { box[0] = Math.min(box[0], p.x - 4); box[2] = Math.min(box[2], p.z - 4); box[3] = Math.max(box[3], p.x + 4); box[5] = Math.max(box[5], p.z + 4); }
      box[4] = Math.max(box[4], (b.h || b.y1) + 9);
    }
    const plain = w.i - start;
    for (const b of list) if (b.tiers?.length && !b.landmark) rooftop(w, b, rng(b.seed * 7919 + Math.round(b.poly[0].x)));
    chunks.push({ start, plain, count: w.i - start, box });
    if (w.v > size) { yield part(); w.v = w.i = 0; chunks = []; }
  }
  if (w.i) yield part();
}

export function uploadWalls(gl, { bytes, index, chunks }) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
  const attr = (i, n, type, norm, off) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, WALL_STRIDE, off); };
  attr(0, 3, gl.FLOAT, false, 0); attr(1, 2, gl.FLOAT, false, 12); attr(2, 2, gl.UNSIGNED_SHORT, false, 20); attr(3, 4, gl.UNSIGNED_BYTE, true, 24);
  gl.enableVertexAttribArray(4); gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_BYTE, WALL_STRIDE, 28); attr(5, 2, gl.SHORT, true, 32);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, chunks };
}

// ---------------------------------------------------------------- ground

/** Builders keyed by map cell, so that far cells can be skipped. */
export class Cells {
  constructor(size) { this.size = size; this.map = new Map(); }
  at(x, z) {
    const k = `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
    if (!this.map.has(k)) this.map.set(k, new Builder(600));
    return this.map.get(k);
  }
  list() {
    return [...this.map.values()].filter((b) => b.ic).map((b) => {
      const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let i = 0; i < b.vc; i++) for (let a = 0; a < 3; a++) { const v = b.f[i * 7 + a]; box[a] = Math.min(box[a], v); box[a + 3] = Math.max(box[a + 3], v); }
      return { b, box };
    });
  }
}
const longest = (poly) => { let l = 0, d = [1, 0]; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], k = Math.hypot(q.x - p.x, q.z - p.z); if (k > l) { l = k; d = [(q.x - p.x) / k, (q.z - p.z) / k]; } }); return d; };

export function buildGround(city) {
  const cells = new Cells(700);
  const plane = new Builder(500);
  plane.color('808080', M.ASPHALT).cap(city.shore, triangulate(city.shore), 0);
  for (const b of city.blocks) {
    const c = centroid(b.curb), g = cells.at(c.x, c.z), [dx, dz] = longest(b.curb), edge = roundCorners(b.curb, 3.4);
    const uv = (p) => [(p.x - c.x) * dx + (p.z - c.z) * dz, -(p.x - c.x) * dz + (p.z - c.z) * dx], top = inset(edge, 0.16);
    const walk = top.length >= 3 ? top : edge, green = b.park && !b.park.plaza;
    g.color(green ? '5c6b2c' : 'b0aca2', M.SIDEWALK).cap(walk, triangulate(walk), KERB, uv);
    let run = 0;
    g.color('a8a49a', M.CURB);
    edge.forEach((p, i) => {
      const q = edge[(i + 1) % edge.length], l = Math.hypot(q.x - p.x, q.z - p.z), nx = (q.z - p.z) / l, nz = -(q.x - p.x) / l, u = [run, 0, run + l, 0, run + l, 1, run, 1];
      g.quad([p.x, 0, p.z], [p.x, KERB, p.z], [q.x, KERB, q.z], [q.x, 0, q.z], [run, 0, run, 1, run + l, 1, run + l, 0], [nx, 0, nz]);
      g.quad([p.x, KERB, p.z], [q.x, KERB, q.z], [q.x - nx * 0.17, KERB + 0.001, q.z - nz * 0.17], [p.x - nx * 0.17, KERB + 0.001, p.z - nz * 0.17], u, [0, 1, 0]);
      run += l;
    });
    const inner = green ? inset(b.curb, b.park.big ? 7 : 4.5) : b.inner;
    if (inner.length >= 3) g.color('7f8270', green ? M.GRASS : M.YARD).cap(inner, triangulate(inner), KERB + (green ? 0.05 : 0.006), uv);
  }
  // The strip between the highway and the water, and the sea wall.
  const ring = inset(city.ring, -11).length ? city.ring : city.ring, n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n], sp = city.shore[i], sq = city.shore[(i + 1) % n], out = (a, s, k) => { const l = Math.hypot(s.x - a.x, s.z - a.z); return { x: a.x + ((s.x - a.x) / l) * k, z: a.z + ((s.z - a.z) / l) * k }; };
    const lp = Math.hypot(sp.x - p.x, sp.z - p.z), lq = Math.hypot(sq.x - q.x, sq.z - q.z);
    const bands = [[12.5 / 46, 17.5 / 46, 'b0aca2', M.SIDEWALK], [17.5 / 46, 37 / 46, '5c6b2c', M.GRASS], [37 / 46, 1, 'a8a69c', M.SIDEWALK]];
    const steps = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.z - p.z) / 300));
    for (let k = 0; k < steps; k++) {
      const at = (t, f) => { const a = out(p, sp, lp * f), c = out(q, sq, lq * f); return [lerp(a.x, c.x, t), KERB, lerp(a.z, c.z, t)]; }, t0 = k / steps, t1 = (k + 1) / steps, g = cells.at(at(t0, 0.5)[0], at(t0, 0.5)[2]);
      for (const [f0, f1, col, mat] of bands) { const L = Math.hypot(q.x - p.x, q.z - p.z); g.color(col, mat).quad(at(t0, f1), at(t1, f1), at(t1, f0), at(t0, f0), [t0 * L, f1 * 46, t1 * L, f1 * 46, t1 * L, f0 * 46, t0 * L, f0 * 46], [0, 1, 0]); }
      const e0 = at(t0, 1), e1 = at(t1, 1), h0 = at(t0, bands[0][0]), h1 = at(t1, bands[0][0]), nn = [0.7, 0, 0.7];
      g.color('8f8b80', M.STONE).quad([e0[0], -4, e0[2]], [e1[0], -4, e1[2]], e1, e0, undefined, [sp.x - p.x > 0 ? 1 : -1, 0, 0]);
      g.color('a8a49a', M.CURB).quad([h0[0], 0, h0[2]], [h1[0], 0, h1[2]], h1, h0, undefined, nn);
    }
  }
  piers(city, cells);
  centralPark(cells);
  return { plane, cells };
}

function piers(city, cells) {
  const r = rng(12);
  for (let i = 0; i < city.shore.length; i++) {
    const p = city.shore[i], q = city.shore[(i + 1) % city.shore.length], l = Math.hypot(q.x - p.x, q.z - p.z), dx = (q.x - p.x) / l, dz = (q.z - p.z) / l, nx = dz, nz = -dx;
    const west = p.x < -300 && p.z > -S(62) && p.z < 1200;
    if (!west) continue;
    for (let s = 40; s < l - 40; s += r.range(95, 170)) {
      const w = r.range(16, 34), len = r.range(110, 250), x = p.x + dx * s + nx * len / 2, z = p.z + dz * s + nz * len / 2, g = cells.at(x, z), green = r() < 0.4;
      g.color('8a867c', M.STONE).box(x, -1.9, z, len, 4, w, nx, nz);
      g.color(green ? '5c6b2c' : '9a968c', green ? M.GRASS : M.PATH).box(x, 0.13, z, len - 3, 0.1, w - 3, nx, nz);
      if (!green && r() < 0.6) g.color(r.pick(['a9b4ba', '8c9aa3', 'b7a68c']), M.STONE).box(x, 5, z, len * 0.82, 9.5, w * 0.8, nx, nz);
    }
  }
}

function ellipse(x, z, rx, rz, n = 40, wob = 0.06) { return Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU, k = 1 + wob * Math.sin(a * 5 + x) + wob * 0.7 * Math.sin(a * 3 + z); return { x: x + Math.cos(a) * rx * k, z: z + Math.sin(a) * rz * k, t: -1 }; }); }
export const parkWaters = () => WATERS.map(([u, st, rx, rz], i) => ellipse(u, -S(st), rx, rz, 44, i ? 0.08 : 0.03));

function ribbon(cells, line, width, y, color, mat, closed = true) {
  const n = line.length, side = line.map((p, i) => { const a = line[(i + n - 1) % n], b = line[(i + 1) % n], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [-(b.z - a.z) / l, (b.x - a.x) / l]; });
  let run = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p = line[i], q = line[(i + 1) % n], a = side[i], c = side[(i + 1) % n], h = width / 2, l = Math.hypot(q.x - p.x, q.z - p.z);
    cells.at(p.x, p.z).color(color, mat).quad([p.x - a[0] * h, y, p.z - a[1] * h], [q.x - c[0] * h, y, q.z - c[1] * h], [q.x + c[0] * h, y, q.z + c[1] * h], [p.x + a[0] * h, y, p.z + a[1] * h], [run, 0, run + l, 0, run + l, width, run, width], [0, 1, 0]);
    run += l;
  }
}
function centralPark(cells) {
  const y = KERB + 0.075, drive = parkDrive();
  ribbon(cells, drive, 11, y, '808080', M.ASPHALT);
  ribbon(cells, drive.map((p) => ({ x: lerp(p.x, -430, 0.012), z: p.z })), 0.13, y + 0.012, 'e8e4d8', M.MARK);
  const r = rng(3);
  for (let i = 0; i < 26; i++) { // footpaths that wander between the two sides
    const z0 = -S(60 + i * 1.92), line = [];
    for (let k = 0; k <= 24; k++) { const x = -845 + k * 34.6; line.push({ x, z: z0 + Math.sin(k * 0.55 + i * 1.7) * 28 + r.range(-3, 3) }); }
    const dry = []; for (const p of line) { if (inWater(p.x, p.z, 6)) { if (dry.length > 1) ribbon(cells, dry, 3.2, y - 0.008, 'a39a8a', M.PATH, false); dry.length = 0; } else dry.push(p); }
    if (dry.length > 1) ribbon(cells, dry, 3.2, y - 0.008, 'a39a8a', M.PATH, false);
  }
}

// ---------------------------------------------------------------- road paint

export function buildPaint(city) {
  const cells = new Cells(500), y = 0.012, W = 'e2e0d8', Y = 'd9a62a';
  for (const e of city.edges) {
    const a = city.nodes[e.a], b = city.nodes[e.b], r = city.roads[e.road], g = cells.at((a.x + b.x) / 2, (a.z + b.z) / 2), { dx, dz } = e, nx = -dz, nz = dx, h = e.w / 2;
    const quad = (s0, s1, o0, o1) => { const p = (s, o) => [a.x + dx * s + nx * o, y, a.z + dz * s + nz * o]; g.quad(p(s0, o0), p(s1, o0), p(s1, o1), p(s0, o1), undefined, [0, 1, 0]); };
    const back = (n) => { let w = 0, lit = 0; for (const o of n.out) if (o.edge !== e.id) { const k = city.edges[o.edge], along = Math.abs(k.dx * dx + k.dz * dz); if (along < 0.9) { w = Math.max(w, k.w / 2 / Math.max(0.55, Math.sqrt(1 - along * along))); lit++; } } return lit ? w + 1.1 : 0; };
    const s0 = back(a), s1 = back(b);
    let from = s0, to = e.len - s1;
    if (to - from > 4) { // the lanes, so that the surface can be worn by the wheels that use it
      const p = (s, o) => [a.x + dx * s + nx * o, y - 0.006, a.z + dz * s + nz * o]; g.color([h / 20, 1, 0], M.ASPHALT).quad(p(from, -h), p(to, -h), p(to, h), p(from, h), [-h, from, -h, to, h, to, h, from], [0, 1, 0]);
    }
    g.color(W, M.MARK);
    if (!r.ring && to - from > 16) for (const [has, at, dir] of [[s0, s0, 1], [s1, e.len - s1, -1]]) {
      if (!has) continue;
      for (let o = -h + 0.7; o < h - 0.5; o += 1.05) quad(at, at + dir * 3.1, o, o + 0.5);
      const stop = at + dir * 4.5; quad(stop, stop + dir * 0.45, -h + 0.4, h - 0.4);
      if (dir > 0) from = stop + 0.6; else to = stop - 0.6;
    }
    if (to - from < 8) continue;
    if (r.ring) { for (let s = from; s < to - 3; s += 12) for (const o of [-7.3, -3.7, 3.7, 7.3]) quad(s, s + 3, o - 0.07, o + 0.07); g.color(Y); quad(from, to, -0.32, -0.18); quad(from, to, 0.18, 0.32); continue; }
    if (e.w < 9) continue;
    if (e.w >= 13) { quad(from, to, -h + 2.35, -h + 2.47); quad(from, to, h - 2.47, h - 2.35); } else quad(from, to, h - 2.5, h - 2.38);
    if (e.w >= 13) {
      if (!e.dir) { g.color(Y); quad(from, to, -0.22, -0.1); quad(from, to, 0.1, 0.22); g.color(W); }
      const inner = h - 2.4, lanes = Math.max(1, Math.round((inner * 2) / 3.4));
      for (let i = 1; i < lanes; i++) { const o = -inner + (i * inner * 2) / lanes; if (!e.dir && Math.abs(o) < 1) continue; for (let s = from + 2; s < to - 3; s += 11) quad(s, s + 3, o - 0.06, o + 0.06); }
    }
  }
  return cells;
}

// ---------------------------------------------------------------- the far shores, bridges and one-off shapes

function bridge(b, s) {
  const at = (t, o, y) => [s.p.x + s.dx * t * s.len - s.dz * o, y, s.p.z + s.dz * t * s.len + s.dx * o], h = s.half, N = 60, stone = s.style === 'stone';
  const col = stone ? 'b9a78c' : s.style === 'blue' ? '6f8aa6' : s.style === 'truss' ? '9a8f7c' : '7d858c', mat = stone ? M.STONE : M.MATTE;
  for (let i = 0; i < N; i++) {
    const t0 = i / N, t1 = (i + 1) / N, y0 = s.deck(t0) + 0.02, y1 = s.deck(t1) + 0.02, L0 = t0 * s.len, L1 = t1 * s.len;
    b.color(stone ? '8f7657' : '808080', stone ? M.WOOD : M.ASPHALT).quad(at(t0, -h, y0), at(t1, -h, y1), at(t1, h, y1), at(t0, h, y0), [-h, L0, -h, L1, h, L1, h, L0], [0, 1, 0]);
    if (t0 > 0.012 && t1 < 0.988) for (const o of [-h, h]) {
      b.color(stone ? '7a6a55' : col, M.MATTE).quad(at(t0, o, y0 - 2.4), at(t1, o, y1 - 2.4), at(t1, o, y1), at(t0, o, y0), undefined, [-s.dz * Math.sign(o), 0, s.dx * Math.sign(o)]);
      b.color('4a4d50', M.MATTE).tube([at(t0, o, y0 + 1.15), at(t1, o, y1 + 1.15)], 0.05, 5, false).tube([at(t0, o, y0 + 0.6), at(t1, o, y1 + 0.6)], 0.03, 4, false);
      for (let k = 0; k < 8; k++) { const t = lerp(t0, t1, k / 8), y = s.deck(t); b.tube([at(t, o, y), at(t, o, y + 1.15)], 0.03, 4, false); }
      if (y0 > 5) { b.color('5b5f63', M.MATTE).quad(at(t0, -h, y0 - 2.4), at(t0, h, y0 - 2.4), at(t1, h, y1 - 2.4), at(t1, -h, y1 - 2.4), undefined, [0, -1, 0]); }
      if ((t0 < 0.3 || t0 > 0.72) && y0 > 4 && i % 2 === 0) b.color(stone ? 'a08a70' : '7c8084', stone ? M.STONE : M.MATTE).box(...at(t0, o * 0.7, (y0 - 2.4) / 2), stone ? 5 : 1.6, y0 - 2.4, 1.8, s.dx, s.dz);
    }
  }
  const T = [0.345, 0.635], top = s.name.startsWith('George') ? 150 : stone ? 84 : 98;
  for (const t of T) {
    const [x, , z] = at(t, 0, 0);
    b.color(col, mat);
    if (stone) {
      for (const o of [-10.5, 0, 10.5]) { const p = at(t, o, 0); b.box(p[0], 32, p[2], 9, 76, o ? 6 : 5, s.dx, s.dz); }
      b.box(x, 76, z, 9.6, 12, 27.6, s.dx, s.dz).box(x, 83, z, 10.8, 2.4, 29, s.dx, s.dz).box(x, 18, z, 11, 42, 29, s.dx, s.dz);
      for (const o of [-5.4, 5.4]) for (const k of [-1, 1]) { const p = at(t, o + k * 1.9, 0); b.box(p[0], 68.4, p[2], 8.8, 5.5, 1.6, s.dx, s.dz); }
    } else {
      for (const o of [-h - 1, h + 1]) { const p = at(t, o, 0); b.box(p[0], top / 2 - 2, p[2], 5, top, 3.4, s.dx, s.dz); }
      for (const y of [top - 3, top * 0.72, s.deck(t) - 5]) b.box(x, y, z, 4, 4, h * 2, s.dx, s.dz);
    }
  }
  if (s.style === 'truss') {
    for (const o of [-h - 0.5, h + 0.5]) for (let i = 8; i < 50; i++) { const t = i / 58, t2 = (i + 1) / 58, y = s.deck(t), hh = (k) => 9 + 34 * Math.exp(-(((k - 0.345) / 0.07) ** 2)) + 34 * Math.exp(-(((k - 0.635) / 0.07) ** 2)); b.color(col, M.MATTE).tube([at(t, o, y + hh(t)), at(t2, o, s.deck(t2) + hh(t2))], 0.9, 4, false).tube([at(t, o, y), at(t2, o, s.deck(t2) + hh(t2))], 0.45, 4, false).tube([at(t, o, y), at(t, o, y + hh(t))], 0.45, 4, false); }
    return;
  }
  const cable = (t) => { const peak = top - 1; if (t < T[0]) { const k = (t - 0.06) / (T[0] - 0.06); return lerp(s.deck(0.06) + 1, peak, k ** 1.45); } if (t > T[1]) { const k = (0.94 - t) / (0.94 - T[1]); return lerp(s.deck(0.94) + 1, peak, k ** 1.45); } const k = (t - (T[0] + T[1]) / 2) / ((T[1] - T[0]) / 2); return lerp(s.deck(0.49) + 3, peak, k * k); };
  for (const o of stone ? [-h - 0.3, -2.1, 2.1, h + 0.3] : [-h - 0.8, h + 0.8]) {
    const line = []; for (let i = 0; i <= 80; i++) { const t = lerp(0.06, 0.94, i / 80); line.push(at(t, o, cable(t))); }
    b.color(stone ? 'c9c3b6' : col, M.MATTE).tube(line, stone ? 0.24 : 0.42, 7, false);
    for (let i = 1; i < 130; i++) { const t = lerp(0.06, 0.94, i / 130), y = cable(t), d = s.deck(t); if (y - d > 2) b.color('a3a097', M.MATTE).tube([at(t, o, d), at(t, o, y)], 0.045, 3, false); }
    if (stone) for (const c of T) for (const k of [-1, 1]) for (let i = 1; i < 15; i++) { const t = c + k * i * 0.0088; b.tube([at(c, o, 80), at(t, o, s.deck(t) + 1)], 0.04, 3, false); }
  }
}

export function buildLandmarks(city) {
  const cells = new Cells(1500), y = KERB;
  for (const s of SPANS) bridge(cells.at(s.p.x + s.dx * s.len / 2, s.p.z + s.dz * s.len / 2), s);
  for (const land of LANDS) {
    const c = centroid(land.poly), g = cells.at(c.x, c.z);
    g.color(land.green ? '6d6a35' : '6b6d5c', M.LAND).cap(land.poly, triangulate(land.poly), 0.2);
    land.poly.forEach((p, i) => { const q = land.poly[(i + 1) % land.poly.length], l = Math.hypot(q.x - p.x, q.z - p.z); g.color('7d786c', M.LAND).quad([p.x, -4, p.z], [p.x, 0.2, p.z], [q.x, 0.2, q.z], [q.x, -4, q.z], undefined, [(q.z - p.z) / l, 0, -(q.x - p.x) / l]); });
    if (land.statue) {
      g.color('b8a88c', M.STONE).box(c.x, 10, c.z, 42, 20, 42).box(c.x, 33, c.z, 19, 27, 19);
      g.color('6fa08c', M.STONE).lathe(c.x, 46, c.z, [[0, 0], [6, 0], [5.4, 8], [4.6, 18], [4.2, 27], [2.4, 31], [1.3, 32.5], [1.9, 34.5], [1.7, 37], [0, 38]], 14).tube([[c.x + 3, 74, c.z], [c.x + 5, 82, c.z], [c.x + 5.4, 90, c.z]], [1.3, 1, 0.8], 8);
      g.color('ffc65a', M.GLOW); const n = g.vc; g.sphere(c.x + 5.4, 92, c.z, 1.3, 1.8); for (let i = n; i < g.vc; i++) { g.f[i * 7 + 5] = 0.9; g.f[i * 7 + 6] = 4; }
      for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * 2.6; g.color('6fa08c', M.STONE).tube([[c.x + Math.sin(a) * 1.4, 83, c.z - 0.4], [c.x + Math.sin(a) * 4, 83 + Math.cos(a) * 3.4, c.z - 0.6]], [0.3, 0.05], 5); }
    }
  }
  for (const b of city.buildings) {
    const l = b.landmark; if (!l) continue;
    const x = l.at[0], z = -l.at[1], g = cells.at(x, z), top = Math.max(0, ...l.boxes.map((k) => k[3]));
    if (l.spire) g.color('b9bdc0', M.METAL).lathe(x, l.spire[1], z, [[l.spire[0], 0], [l.spire[0] * 0.55, l.spire[2] * 0.3], [l.spire[0] * 0.2, l.spire[2] * 0.6], [0.05, l.spire[2]]], 10);
    if (l.drum) { const [r, a, h, c] = l.drum; g.color(c, M.STONE); for (let i = 0, n = r > 30 ? 1 : 5; i < n; i++) { const k = r > 30 ? r : r * (0.82 + i * 0.07), y0 = a + (h / n) * i; g.lathe(x, y0, z, [[k * 0.97, 0], [k, 0.4], [k, (h / n) * 0.78], [k * 0.94, (h / n) * 0.8], [k * 0.94, h / n], [0, h / n]], 40); } }
    if (l.crown) { // stacked steel arches
      const [w, y0, h] = l.crown;
      g.color('c9cdd1', M.METAL);
      for (let i = 0; i < 7; i++) { const t = i / 7, k = w * (1 - t) ** 0.8 + 1.4; g.box(x, y0 + h * 0.46 * t + 2.6, z, k, h * 0.11, k); }
      g.lathe(x, y0 + h * 0.44, z, [[3, 0], [1.2, h * 0.16], [0.35, h * 0.34], [0.04, h * 0.6]], 8);
    }
    if (l.prism) { // a square that turns 45 degrees on its way up
      const [w, y0, y1] = l.prism, lo = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + i * w / 2, y0, z + j * w / 2]), hi = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([i, j]) => [x + i * w / 2, y1, z + j * w / 2]);
      const f = (a, c, d) => { const i0 = g.vc; g.quad(a, c, d, d); void i0; };
      g.color('8fa9b8', M.PAINT); for (let i = 0; i < 4; i++) { f(lo[(i + 1) % 4], lo[i], hi[i]); f(hi[i], hi[(i + 1) % 4], lo[(i + 1) % 4]); }
      g.color('9aa2a6', M.STONE).quad(hi[0], hi[3], hi[2], hi[1]);
    }
    if (l.name === 'New York Times Building' || top === 0) continue;
  }
  arch(cells.at(0, -S(7.3)), 0, -S(7.15), y);
  steps(cells, city);
  highLine(cells);
  return cells;
}

function arch(b, x, z, y) {
  b.color('ddd6c6', M.STONE);
  for (const s of [-1, 1]) b.box(x + s * 6.6, y + 7, z, 5.4, 14, 5.6);
  for (let i = 0; i < 9; i++) { const a = (i + 0.5) / 9 * Math.PI, c = Math.cos(a), k = Math.sin(a); b.box(x + c * 4.5, y + 9.6 + k * 4.5, z, 1.75, 1.75, 5.4, 1, 0); }
  b.box(x, y + 17, z, 18.6, 5.2, 5.8).box(x, y + 19.9, z, 20, 0.7, 7).box(x, y + 14.3, z, 19.2, 0.5, 6.4).box(x, y + 22, z, 16, 3.6, 4.6);
}
function steps(cells, city) { // red glass steps at the top of Times Square
  const x = -632, z = -S(47) + 26, b = cells.at(x, z);
  for (let i = 0; i < 16; i++) { b.color('d0141c', M.GLOW); const n = b.vc; b.box(x, KERB + i * 0.15 + 0.08, z - i * 0.62, 12, 0.16 + 0, 0.62); for (let k = n; k < b.vc; k++) { b.f[k * 7 + 5] = 0.55; b.f[k * 7 + 6] = 1.6; } b.color('7a0c12', M.PAINT).box(x, (i * 0.15) / 2, z - i * 0.62, 11.9, i * 0.15 + 0.12, 0.6); }
  void city;
}
function highLine(cells) { // the old freight viaduct along the west side, now a garden
  const line = []; for (let v = 1010; v < S(33); v += 26) line.push({ x: -1435 + Math.sin(v * 0.004) * 6, z: -v });
  for (let i = 0; i + 1 < line.length; i++) {
    const p = line[i], q = line[i + 1], l = Math.hypot(q.x - p.x, q.z - p.z), dx = (q.x - p.x) / l, dz = (q.z - p.z) / l, mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2, b = cells.at(mx, mz);
    b.color('4a4f4c', M.MATTE).box(mx, 8.1, mz, l + 0.4, 1.5, 9, dx, dz); b.color('9a9384', M.PATH).box(mx, 8.9, mz, l + 0.2, 0.12, 3.4, dx, dz); b.color('6d6a35', M.GRASS).box(mx - dz * 3, 9, mz + dx * 3, l, 0.5, 2.4, dx, dz).box(mx + dz * 3, 9, mz - dx * 3, l, 0.5, 2.4, dx, dz);
    for (const o of [-3.8, 3.8]) b.color('3f4441', M.MATTE).box(p.x - dz * o, 3.7, p.z + dx * o, 0.7, 7.4, 0.5, dx, dz);
  }
}
