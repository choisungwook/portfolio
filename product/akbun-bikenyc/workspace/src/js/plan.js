// Turns the street map into a city: crossings, blocks, sidewalks, lots, buildings, trees.
import { ROADS, SHORE, PARKS, LANDMARKS, BRIDGES, STYLE, BLOCK, S, hood, districtOf, core } from './city.js';
import { area, bounds, centroid, clip, inset, inside, toSegment } from './geo.js';
import { rng, hash2, clamp, lerp, wrapAngle } from './math.js';
import T from '../design/tokens.json' with { type: 'json' };

const JOIN = 7; // crossings closer than this become one
const OVERRUN = 20; // streets run on this far so that near misses still meet

/** Spatial buckets for things with a box. */
export class Grid {
  constructor(size) { this.size = size; this.cells = new Map(); }
  static key(i, j) { return i * 100003 + j; }
  add(item, x0, z0, x1, z1) {
    const s = this.size;
    for (let i = Math.floor(x0 / s); i <= Math.floor(x1 / s); i++) for (let j = Math.floor(z0 / s); j <= Math.floor(z1 / s); j++) {
      const k = Grid.key(i, j), c = this.cells.get(k);
      if (c) c.push(item); else this.cells.set(k, [item]);
    }
  }
  at(x, z) { return this.cells.get(Grid.key(Math.floor(x / this.size), Math.floor(z / this.size))) || []; }
  near(x, z, r) {
    const s = this.size, out = new Set();
    for (let i = Math.floor((x - r) / s); i <= Math.floor((x + r) / s); i++) for (let j = Math.floor((z - r) / s); j <= Math.floor((z + r) / s); j++) {
      const c = this.cells.get(Grid.key(i, j));
      if (c) for (const it of c) out.add(it);
    }
    return out;
  }
}

function shoreline() {
  const poly = SHORE.map(([u, v]) => ({ x: u, z: -v, t: -1 }));
  return area(poly) > 0 ? poly : poly.reverse();
}

function highwayName(x, z) {
  const st = -z / BLOCK;
  if (x < 0) return st < 14 ? 'West Street' : st < 59 ? 'Twelfth Avenue' : st < 192 ? 'Henry Hudson Parkway' : 'Seaman Avenue';
  return st < 124 ? (st < -18 ? 'South Street' : 'FDR Drive') : 'Harlem River Drive';
}

// ---------------------------------------------------------------- crossings

export function buildNetwork() {
  const shore = shoreline(), ring = inset(shore, 46);
  const roads = ROADS.map((r) => ({ ...r }));
  const byName = new Map();
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    // Cut long stretches so that the name can change along the way.
    const parts = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.z - p.z) / 400));
    for (let k = 0; k < parts; k++) {
      const a = [lerp(p.x, q.x, k / parts), lerp(p.z, q.z, k / parts)], b = [lerp(p.x, q.x, (k + 1) / parts), lerp(p.z, q.z, (k + 1) / parts)];
      const name = highwayName((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      roads.push({ name, short: name.replace('Street', 'St').replace('Avenue', 'Ave').replace('Parkway', 'Pkwy').replace('Drive', 'Dr').replace('Twelfth', '12'), kind: 'avenue', w: 22, sw: 5, dir: 0, ring: true, pts: [a, b] });
    }
  }

  const segs = [];
  roads.forEach((r, id) => {
    r.id = id;
    if (!byName.has(r.name)) byName.set(r.name, id);
    const pts = r.pts.map((p) => [...p]);
    if (!r.ring) for (const [e, o] of [[0, 1], [pts.length - 1, pts.length - 2]]) {
      const dx = pts[e][0] - pts[o][0], dz = pts[e][1] - pts[o][1], l = Math.hypot(dx, dz);
      pts[e] = [pts[e][0] + (dx / l) * OVERRUN, pts[e][1] + (dz / l) * OVERRUN];
    }
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      segs.push({ road: id, ax, az, bx, bz, cuts: [0, 1], x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
    }
  });
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const s = segs[i], t = segs[j];
    if (s.x1 < t.x0 || t.x1 < s.x0 || s.z1 < t.z0 || t.z1 < s.z0) continue;
    const ux = s.bx - s.ax, uz = s.bz - s.az, vx = t.bx - t.ax, vz = t.bz - t.az, det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-6 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) continue;
    const wx = t.ax - s.ax, wz = t.az - s.az, a = (wx * vz - wz * vx) / det, b = (wx * uz - wz * ux) / det;
    if (a < -1e-9 || a > 1 + 1e-9 || b < -1e-9 || b > 1 + 1e-9) continue;
    s.cuts.push(clamp(a)); t.cuts.push(clamp(b));
  }

  const nodes = [], near = new Map();
  const nodeAt = (x, z) => {
    const i = Math.floor(x / 20), j = Math.floor(z / 20);
    let best = -1, bd = JOIN;
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const n of near.get(Grid.key(a, b)) || []) {
      const d = Math.hypot(nodes[n].x - x, nodes[n].z - z);
      if (d < bd) { bd = d; best = n; }
    }
    if (best >= 0) return best;
    const k = Grid.key(i, j);
    nodes.push({ id: nodes.length, x, z, out: [] });
    if (near.has(k)) near.get(k).push(nodes.length - 1); else near.set(k, [nodes.length - 1]);
    return nodes.length - 1;
  };

  const found = new Map();
  for (const s of segs) {
    s.cuts.sort((a, b) => a - b);
    let last = -1;
    for (const c of s.cuts) {
      const n = nodeAt(lerp(s.ax, s.bx, c), lerp(s.az, s.bz, c));
      if (last >= 0 && n !== last) {
        const mx = (nodes[n].x + nodes[last].x) / 2, mz = (nodes[n].z + nodes[last].z) / 2;
        const key = Math.min(n, last) * 1e6 + Math.max(n, last), old = found.get(key);
        if (roads[s.road].ring || inside(ring, mx, mz)) {
          if (!old || roads[old.road].w < roads[s.road].w) found.set(key, { a: last, b: n, road: s.road });
        }
      }
      last = n;
    }
  }
  let edges = [...found.values()];
  for (;;) {
    const degree = new Int32Array(nodes.length);
    for (const e of edges) { degree[e.a]++; degree[e.b]++; }
    const kept = edges.filter((e) => degree[e.a] > 1 && degree[e.b] > 1);
    if (kept.length === edges.length) break;
    edges = kept;
  }
  edges.forEach((e, id) => {
    const a = nodes[e.a], b = nodes[e.b], r = roads[e.road];
    e.id = id;
    e.len = Math.hypot(b.x - a.x, b.z - a.z);
    e.dx = (b.x - a.x) / e.len; e.dz = (b.z - a.z) / e.len;
    e.w = r.w; e.dir = r.dir;
    e.uptown = Math.abs(e.dz) > Math.abs(e.dx);
    a.out.push({ edge: id, to: e.b, angle: Math.atan2(e.dz, e.dx) });
    b.out.push({ edge: id, to: e.a, angle: Math.atan2(-e.dz, -e.dx) });
  });
  for (const n of nodes) n.out.sort((p, q) => p.angle - q.angle);
  return { shore, ring, roads, nodes, edges, byName };
}

// ---------------------------------------------------------------- blocks

function faces({ nodes, edges }) {
  const out = [], used = new Uint8Array(edges.length * 2);
  for (const first of edges) for (const side of [0, 1]) {
    if (used[first.id * 2 + side]) continue;
    const face = [];
    let e = first, from = side ? e.b : e.a, guard = 5000;
    for (;;) {
      const s = from === e.a ? 0 : 1;
      if (used[e.id * 2 + s] || !guard--) break;
      used[e.id * 2 + s] = 1;
      const to = s ? e.a : e.b, n = nodes[from];
      face.push({ x: n.x, z: n.z, t: e.road });
      const list = nodes[to].out, back = list.findIndex((o) => o.edge === e.id);
      const next = list[(back + list.length - 1) % list.length];
      from = to; e = edges[next.edge];
    }
    if (face.length >= 3 && area(face) > 0) out.push(face);
  }
  return out;
}

/** Join edges of one road that run straight on. */
function straighten(face) {
  const out = [];
  for (let i = 0; i < face.length; i++) {
    const o = face[(i + face.length - 1) % face.length], p = face[i], q = face[(i + 1) % face.length];
    const ax = p.x - o.x, az = p.z - o.z, bx = q.x - p.x, bz = q.z - p.z;
    const bend = Math.abs(ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1);
    if (o.t === p.t && bend < 0.02 && ax * bx + az * bz > 0) continue;
    out.push(p);
  }
  return out;
}

const PALETTE = Object.values(T.walls).map((w) => w.colors); // in the order of STYLE
export const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function pickStyle(mix, r) {
  let sum = 0;
  for (const [, w] of mix) sum += w;
  let k = r() * sum;
  for (const [s, w] of mix) { k -= w; if (k <= 0) return s; }
  return mix[0][0];
}

export const FLOOR = { 0: 3.4, 1: 3.15, 2: 4.1, 3: 3.15, 4: 3.7, 5: 3.8, 6: 4, 7: 2.9, 8: 3.5 };
const { ROW, TENEMENT, IRON, PREWAR, DECO, STRIP, GLASS, SLAB, PLAIN } = STYLE;

function raise(poly, style, floors, r) {
  const fh = FLOOR[style], h = floors * fh + (style === ROW ? 1.2 : 1.6), tiers = [];
  if (floors < 13 || style === SLAB) return [{ poly, y0: 0, y1: h }];
  let y = 0, p = poly;
  const steps = style === GLASS ? (r() < 0.5 ? [[1, 0]] : [[0.22 + r() * 0.2, 0], [1, 4]])
    : style === STRIP ? [[0.12 + r() * 0.2, 0], [1, 5]]
      : floors > 24 ? [[0.36, 0], [0.62, 3.2], [0.85, 3], [1, 3]] : [[0.68, 0], [0.88, 3], [1, 2.6]];
  for (const [part, step] of steps) {
    const q = step ? inset(p, step) : p;
    if (!q.length || area(q) < 90) break;
    const top = Math.round(floors * part) * fh + (part === 1 ? 1.6 : 0.9);
    tiers.push({ poly: q.map((v) => ({ ...v })), y0: y, y1: top });
    y = top; p = q;
  }
  return tiers;
}

function buildLots(block, buildings) {
  const inner = block.inner;
  if (inner.length < 3 || area(inner) < 60) return;
  const { x, z } = centroid(inner), kind = districtOf(block.hood), r = rng(hash2(x, z));
  let axis = null, best = 0;
  inner.forEach((p, i) => {
    const q = inner[(i + 1) % inner.length], l = Math.hypot(q.x - p.x, q.z - p.z);
    if (l > best) { best = l; axis = [(q.x - p.x) / l, (q.z - p.z) / l]; }
  });
  const [ax, az] = axis, bx = -az, bz = ax;
  const range = (nx, nz) => { let lo = Infinity, hi = -Infinity; for (const p of inner) { const d = p.x * nx + p.z * nz; lo = Math.min(lo, d); hi = Math.max(hi, d); } return [lo, hi]; };
  const slice = (poly, nx, nz, lo, hi) => clip(clip(poly, nx, nz, hi), -nx, -nz, -lo);
  const [a0, a1] = range(ax, az), [b0, b1] = range(bx, bz), L = a1 - a0, T = b1 - b0;
  const heart = core(x, z);

  const build = (poly, corner) => {
    if (poly.length < 3 || area(poly) < 28) return;
    let front = -1, len = 0;
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length], l = Math.hypot(q.x - p.x, q.z - p.z) * (p.t >= 0 ? 1 + block.roads[p.t].w / 60 : 0);
      if (l > len) { len = l; front = i; }
    });
    if (front < 0) return;
    const road = block.roads[poly[front].t], busy = road.kind === 'avenue' || road.kind === 'wide';
    const size = area(poly);
    let style = pickStyle(kind.mix, r), floors = Math.round(r.range(kind.fl[0], kind.fl[1]) - 0.4);
    if (heart > 0.25 && kind.fl[1] >= 16) floors = Math.round(lerp(floors * 0.6, floors * 1.25, heart));
    if (busy && kind.fl[1] < 9 && r() < 0.35) floors += 1 + r.int(3);
    if (r() < kind.tall * (busy ? 1.6 : 0.7) * (size > 260 ? 1 : 0.4)) {
      floors = Math.round(r.range(kind.tallFl[0], kind.tallFl[1]) * (heart > 0.1 ? 0.7 + heart * 0.45 : 1));
      if (style === ROW || style === TENEMENT || style === IRON) style = r() < 0.6 ? PREWAR : r() < 0.6 ? SLAB : GLASS;
    }
    if (size < 220) floors = Math.min(floors, 9);
    if (style === ROW && floors > 5) style = TENEMENT;
    if (style === TENEMENT && floors > 7) style = PREWAR;
    if (style === ROW && busy && r() < 0.8) style = TENEMENT;
    floors = Math.max(floors, 2);
    if (!corner) {
      const p = poly[front], q = poly[(front + 1) % poly.length], l = Math.hypot(q.x - p.x, q.z - p.z);
      const nx = -(q.z - p.z) / l, nz = (q.x - p.x) / l, base = nx * p.x + nz * p.z;
      const depth = style === ROW ? r.range(12.5, 16) : style === TENEMENT ? r.range(19, 26) : 38;
      poly = clip(poly, nx, nz, base + depth);
      if (style === ROW) poly = clip(poly, -nx, -nz, -(base + 1.5), p.t);
    }
    if (poly.length < 3) return;
    const list = PALETTE[style], color = rgb(list[r.int(list.length)]).map((c) => clamp(c * r.range(0.93, 1.07)));
    const tiers = raise(poly, style, floors, r);
    if (!tiers.length) return;
    const shop = style !== ROW && style !== SLAB && (busy || r() < kind.shop);
    buildings.push({ poly, tiers, h: tiers[tiers.length - 1].y1, floors, style, color, seed: r.int(255), shop, block: block.id });
  };

  if (kind.sparse) {
    for (let a = a0 + 24; a < a1 - 20; a += 58) for (let b = b0 + 22; b < b1 - 18; b += 56) {
      const cx = ax * a + bx * b, cz = az * a + bz * b, w = r.range(12, 22), d = r.range(8, 11), turn = r() < 0.5;
      const [p, q] = turn ? [d, w] : [w, d];
      const box = [[-p, -q], [p, -q], [p, q], [-p, q]].map(([i, j]) => ({ x: cx + ax * i + bx * j, z: cz + az * i + bz * j, t: -3 }));
      if (!box.every((v) => inside(inner, v.x, v.z))) continue;
      const floors = Math.round(r.range(...kind.fl)), color = rgb(r.pick(['96594a', 'a8674f', '8b5143', 'b08a72']));
      buildings.push({ poly: box, tiers: raise(box, SLAB, floors, r), h: floors * FLOOR[SLAB] + 1.6, floors, style: SLAB, color, seed: r.int(255), shop: false, block: block.id });
    }
    return;
  }

  // Lots that face the avenues close the two ends, and rows back to back fill the middle.
  const cutRow = (poly, nx, nz, lo, hi, corner, through) => {
    for (let at = lo; at < hi - 0.5;) {
      let w = r.range(kind.w[0], kind.w[1]);
      if (hi - at - w < kind.w[0] * 0.8) w = hi - at;
      const part = slice(poly, nx, nz, at, at + w);
      if (part.length) through(part, corner);
      at += w;
    }
  };
  let lo = a0, hi = a1;
  if (L > 80 && T > 22) {
    const deep = clamp(L * 0.16, 15, 30);
    cutRow(slice(inner, ax, az, a0, a0 + deep), bx, bz, b0, b1, true, build);
    cutRow(slice(inner, ax, az, a1 - deep, a1), bx, bz, b0, b1, true, build);
    lo += deep; hi -= deep;
  }
  const middle = slice(inner, ax, az, lo, hi);
  if (!middle.length) return;
  if (T < 32) { cutRow(middle, ax, az, lo, hi, false, build); return; }
  const mid = (b0 + b1) / 2, whole = kind.w[1] > 30 ? 0.45 : 0;
  for (let at = lo; at < hi - 1;) {
    const run = whole && r() < whole ? kind.w[1] * r.range(0.9, 1.3) : r.range(40, 70);
    const end = hi - at - run < 30 ? hi : at + run, part = slice(middle, ax, az, at, end);
    if (whole && run < kind.w[1] * 1.3 && end - at < 70) build(part, true);
    else {
      cutRow(slice(part, bx, bz, b0, mid), ax, az, at, end, false, build);
      cutRow(slice(part, bx, bz, mid, b1), ax, az, at, end, false, build);
    }
    at = end;
  }
}

function landmark(l, buildings) {
  const x = l.at[0], z = -l.at[1];
  const tiers = l.boxes.map(([w, d, y0, y1, style, color]) => ({
    poly: [[-w, -d], [w, -d], [w, d], [-w, d]].map(([i, j]) => ({ x: x + i / 2, z: z + j / 2, t: -3 })), y0, y1, style, color: rgb(color) }));
  const wide = tiers[0] ? tiers[0].poly : Array.from({ length: 24 }, (_, i) => ({ x: x + Math.cos(i / 24 * 6.2832) * l.drum[0], z: z + Math.sin(i / 24 * 6.2832) * l.drum[0], t: -3 }));
  buildings.push({ poly: wide, tiers, h: Math.max(...l.boxes.map((b) => b[3]), l.drum ? l.drum[2] : 0), floors: 20, style: tiers[0] ? tiers[0].style : PLAIN,
    color: tiers[0] ? tiers[0].color : rgb(l.drum[3]), seed: hash2(x, z) % 255, shop: false, block: -1, landmark: l });
}

// ---------------------------------------------------------------- parks

export const WATERS = [ // x, street, half width, half depth: ponds and the reservoir
  [-430, 90.4, 300, 400], [-590, 74.6, 190, 110], [-150, 60.8, 90, 45], [-150, 107.6, 120, 95], [-560, 79.6, 95, 40]];
export const LAWNS = [[-640, 67.4, 120, 130], [-450, 82.8, 130, 130], [-300, 101, 110, 90], [-560, 64, 80, 60]];
const inEllipse = (list, x, z, grow = 0) => list.some(([u, st, rx, rz]) => ((x - u) / (rx + grow)) ** 2 + ((z + S(st)) / (rz + grow)) ** 2 < 1);
export const inWater = (x, z, grow) => inEllipse(WATERS, x, z, grow);

/** The loop drive round Central Park, as a closed line. */
export function parkDrive() {
  const pts = [], n = 120;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), p = 0.32;
    const x = -430 + Math.sign(c) * Math.abs(c) ** p * 345 + 22 * Math.sin(a * 9), z = -S(84.7) + Math.sign(s) * Math.abs(s) ** p * 1900 + 14 * Math.cos(a * 7);
    pts.push({ x, z });
  }
  return pts;
}

function growTrees(blocks, net) {
  const out = [], drive = parkDrive();
  const plant = (x, z, h, r, park, b) => { if (b) { b.trees ||= []; b.trees.push(out.length / 6); } out.push(x, z, h, r() * 6.283, r(), park ? 1 : 0); };
  const met = { x: -72, z: -S(82) };
  for (const b of blocks) {
    const c = centroid(b.curb), r = rng(hash2(c.x, c.z) ^ 0x5bd1);
    if (b.park) {
      const box = bounds(b.curb), step = b.park.big ? 14.5 : 10.5;
      for (let x = box.x0; x < box.x1; x += step) for (let z = box.z0; z < box.z1; z += step) {
        const px = x + r() * step, pz = z + r() * step;
        if (r() < (b.park.plaza ? 0.75 : b.park.big ? 0.08 : 0.35) || !inside(b.curb, px, pz)) continue;
        if (b.park.big) {
          if (inWater(px, pz, 7) || inEllipse(LAWNS, px, pz)) continue;
          if (Math.abs(px - met.x) < 48 && Math.abs(pz - met.z) < 150) continue;
          let near = false;
          for (let i = 0; i < drive.length && !near; i++) near = toSegment(px, pz, drive[i], drive[(i + 1) % drive.length]).d < 8;
          if (near) continue;
        } else if (Math.hypot(px - c.x, pz - c.z) < 14) continue;
        plant(px, pz, r.range(9, 16), r, true);
      }
      continue;
    }
    const density = districtOf(b.hood).trees;
    b.curb.forEach((p, i) => {
      const q = b.curb[(i + 1) % b.curb.length], l = Math.hypot(q.x - p.x, q.z - p.z);
      if (l < 24) return;
      const dx = (q.x - p.x) / l, dz = (q.z - p.z) / l;
      for (let s = r.range(9, 13); s < l - 9; s += r.range(8, 12)) {
        if (r() > density) continue;
        plant(p.x + dx * s - dz * 1.05, p.z + dz * s + dx * 1.05, r.range(8, 13.5), r, false, b);
      }
    });
    if (districtOf(b.hood).sparse) {
      const box = bounds(b.inner.length ? b.inner : b.curb);
      for (let x = box.x0; x < box.x1; x += 13) for (let z = box.z0; z < box.z1; z += 13) {
        if (r() < 0.45 && b.inner.length && inside(b.inner, x, z)) plant(x + r() * 5, z + r() * 5, r.range(8, 13), r, true);
      }
    }
  }
  const r = rng(77);
  net.ring.forEach((p, i) => {
    const q = net.ring[(i + 1) % net.ring.length], l = Math.hypot(q.x - p.x, q.z - p.z), dx = (q.x - p.x) / l, dz = (q.z - p.z) / l;
    for (let s = 6; s < l; s += 11) if (r() < 0.62) { const o = r.range(19, 34); plant(p.x + dx * s + dz * o, p.z + dz * s - dx * o, r.range(6, 11), r, true); }
  });
  return new Float32Array(out);
}

// ---------------------------------------------------------------- everything

export function buildCity() {
  const net = buildNetwork(), blocks = [], buildings = [];
  for (const raw of faces(net)) {
    const face = straighten(raw), curb = inset(face, (p) => net.roads[p.t].w / 2);
    if (curb.length < 3 || area(curb) < 30) continue;
    const c = centroid(curb), park = PARKS.find((k) => inside(face, k.at[0], -k.at[1]));
    const inner = inset(curb, (p) => (p.t >= 0 ? net.roads[p.t].sw : 4));
    const block = { id: blocks.length, face, curb, inner, park, roads: net.roads, hood: hood(c.x, c.z), box: bounds(curb) };
    if (park && park.big) block.hood = 'Central Park';
    blocks.push(block);
    if (!park) buildLots(block, buildings);
  }
  const spans = BRIDGES.map((b) => [{ x: b.a[0], z: -b.a[1] }, { x: b.b[0], z: -b.b[1] }]);
  const kept = buildings.filter(({ poly }) => {
    const v = poly[0]; // no lot is 250 m across, so its first corner rules out nearly everything
    for (const l of LANDMARKS) {
      const x = l.at[0], z = -l.at[1]; if (Math.abs(v.x - x) > l.clear + 250 || Math.abs(v.z - z) > l.clear + 250) continue;
      if (poly.some((p) => Math.abs(p.x - x) < l.clear && Math.abs(p.z - z) < l.clear) || inside(poly, x, z)) return false;
    }
    for (const [p, q] of spans) { // approaches pass over the blocks
      if (toSegment(v.x, v.z, p, q).d > 275) continue;
      const c = centroid(poly); if (toSegment(c.x, c.z, p, q).d <= 24 || poly.some((k) => toSegment(k.x, k.z, p, q).d < 13)) return false;
    }
    return true;
  });
  for (const l of LANDMARKS) landmark(l, kept);
  const solid = new Grid(40);
  kept.forEach((b, id) => {
    b.id = id;
    const k = bounds(b.poly);
    b.box = k;
    solid.add(b, k.x0 - 1, k.z0 - 1, k.x1 + 1, k.z1 + 1);
    if (b.block >= 0) { const k = blocks[b.block]; k.buildings ||= []; k.buildings.push(b); }
  });
  const blockGrid = new Grid(120), edgeGrid = new Grid(120);
  for (const b of blocks) blockGrid.add(b, b.box.x0, b.box.z0, b.box.x1, b.box.z1);
  for (const e of net.edges) {
    const a = net.nodes[e.a], b = net.nodes[e.b];
    edgeGrid.add(e, Math.min(a.x, b.x) - 20, Math.min(a.z, b.z) - 20, Math.max(a.x, b.x) + 20, Math.max(a.z, b.z) + 20);
  }
  return { ...net, blocks, buildings: kept, solid, blockGrid, edgeGrid, trees: growTrees(blocks, net), drive: parkDrive() };
}

/** The street at a point and the nearest street that crosses it. */
export function streetAt(city, x, z) {
  let best = null, bd = 45, k = 0;
  for (const e of city.edgeGrid.near(x, z, 45)) {
    const h = toSegment(x, z, city.nodes[e.a], city.nodes[e.b]), d = h.d - e.w / 2;
    if (d < bd) { bd = d; best = e; k = h.k; }
  }
  if (!best) return null;
  const name = city.roads[best.road].name;
  const crossing = (n) => { for (const o of city.nodes[n].out) { const r = city.roads[city.edges[o.edge].road]; if (r.name !== name) return r.name; } return null; };
  const near = k < 0.5 ? best.a : best.b, other = k < 0.5 ? best.b : best.a;
  return { edge: best, k, name, cross: crossing(near) || crossing(other), d: bd };
}

/** The crossing of two named streets. */
export function crossing(city, a, b) {
  for (const n of city.nodes) {
    const names = n.out.map((o) => city.roads[city.edges[o.edge].road].name);
    if (names.includes(a) && names.includes(b)) return n;
  }
  return null;
}

/** Heading along the street that leaves this crossing nearest to a compass word on the street grid. */
export function facing(city, node, word = 'north') {
  const want = { north: 0, east: Math.PI / 2, south: Math.PI, west: -Math.PI / 2 }[word];
  let best = want, off = 9;
  for (const o of node.out) { const e = city.edges[o.edge], s = e.a === node.id ? 1 : -1, yaw = Math.atan2(e.dx * s, -e.dz * s), d = Math.abs(wrapAngle(yaw - want)); if (d < off) { off = d; best = yaw; } }
  return best;
}

// ---------------------------------------------------------------- traffic lights

const major = (r) => r.kind === 'avenue' || r.kind === 'wide';
/** Lights stand where an avenue or a wide street crosses something. */
export const hasSignal = (city, node) => node.signal ??= node.out.length > 2 && node.out.some((o) => major(city.roads[city.edges[o.edge].road])) && new Set(node.out.map((o) => city.edges[o.edge].road)).size > 1;
/** Share of the 60 s cycle by which a crossing is shifted, so that greens run up the avenues. */
export const phaseOf = (x, z) => { const p = z * 0.0011 + x * 0.0007; return Math.round((p - Math.floor(p)) * 200) / 200 * 0.99; };
/** 'go', 'slow' or 'stop'. The shader that lights the lamps works out the same thing. */
export function signalAt(x, z, uptown, time) {
  const t = (time + phaseOf(x, z) * 60 + (uptown ? 0 : 30)) % 60;
  return t < 26 ? 'go' : t < 29.5 ? 'slow' : 'stop';
}
