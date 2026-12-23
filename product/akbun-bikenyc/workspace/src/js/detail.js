// What you only see up close: stoops, fire escapes, signs, lamps, lights, parked cars, fallen leaves.
// Each block is built when you come near it and dropped when you leave.
import { Builder, M } from './mesh.js';
import { uploadMesh, Instances } from './gl.js';
import { car, bus, bikeFrame, bikeFront, bikeWheel, BIKE } from './models.js';
import { layout } from './facade.js';
import { STYLE } from './city.js';
import { phaseOf, hasSignal, rgb as hex } from './plan.js';
import { SHOP_SIGNS, signUV, adUV } from './textures.js';
import { KERB } from './world.js';
import { rng, hash2, lerp, clamp, TAU, translate, norm3, mul, rotY, rotZ } from './math.js';
import T from '../design/tokens.json' with { type: 'json' };

const PAINTS = T.carPaint.parked, VAN = T.carPaint.van, C = T.street;
export const KINDS = ['sedan', 'suv', 'van', 'pickup', 'taxi'];

/** Bike docks stand on a fixed share of blocks. */
export function placeDocks(city) {
  const out = [];
  for (const b of city.blocks) {
    if (b.id % 5 || b.park?.big || b.curb.length < 3) continue;
    let best = -1, len = 45;
    b.curb.forEach((p, i) => { const q = b.curb[(i + 1) % b.curb.length], l = Math.hypot(q.x - p.x, q.z - p.z), r = city.roads[p.t]; if (l > len && r && !r.ring && r.w >= 9) { len = l; best = i; } });
    if (best < 0) continue;
    const p = b.curb[best], q = b.curb[(best + 1) % b.curb.length], dx = (q.x - p.x) / len, dz = (q.z - p.z) / len, s = len * 0.5;
    out.push({ id: out.length, block: b.id, side: best, s, x: p.x + dx * s + dz * 1.1, z: p.z + dz * s - dx * 1.1, dx, dz, n: 9 });
  }
  return out;
}

const glow = (b, color, day, night, f) => { b.color(color, M.GLOW); const n = b.vc; f(); for (let i = n; i < b.vc; i++) { b.f[i * 7 + 5] = day; b.f[i * 7 + 6] = night; } };

/** Coordinates along a wall: s metres from its start, o metres out from it. */
function wallFrame(b, p, q) {
  const len = Math.hypot(q.x - p.x, q.z - p.z), dx = (q.x - p.x) / len, dz = (q.z - p.z) / len, nx = dz, nz = -dx;
  const at = (s, o, y) => [p.x + dx * s + nx * o, y, p.z + dz * s + nz * o];
  return { len, dx, dz, nx, nz, at,
    box(s, o, y, ls, lo, h) { const c = at(s, o, y); b.box(c[0], c[1], c[2], ls, h, lo, dx, dz); },
    /** Front, top and underside of something shallow. */
    ledge(s0, s1, y0, y1, o) { b.quad(at(s0, o, y0), at(s0, o, y1), at(s1, o, y1), at(s1, o, y0), undefined, [nx, 0, nz]); b.quad(at(s0, 0, y1), at(s1, 0, y1), at(s1, o, y1), at(s0, o, y1), undefined, [0, 1, 0]); b.quad(at(s0, 0, y0), at(s1, 0, y0), at(s1, o, y0), at(s0, o, y0), undefined, [0, -1, 0]); },
    /** A picture on the wall. s runs to the viewer's left. */
    panel(s0, s1, y0, y1, o, uv) { b.quad(at(s0, o, y0), at(s1, o, y0), at(s1, o, y1), at(s0, o, y1), [uv[2], uv[1], uv[0], uv[1], uv[0], uv[3], uv[2], uv[3]], [nx, 0, nz]); } };
}

function stoop(b, bars, F, s, r, stone, iron) {
  const w = 1.5, rise = 1.25, steps = 7, run = 0.29, y0 = KERB, deep = steps * run;
  b.color(stone, M.STONE);
  for (let i = 0; i < steps; i++) F.box(s, 0.5 + (deep - i * run) / 2 - 0.25, y0 + (i + 0.5) * rise / steps, w, deep - i * run + 0.5, rise / steps);
  const color = r.pick(C.doors);
  F.box(s - 0.72, 0.07, rise + 1.42, 0.2, 0.2, 2.55); F.box(s + 0.72, 0.07, rise + 1.42, 0.2, 0.2, 2.55); F.box(s, 0.12, rise + 2.78, 1.85, 0.34, 0.3);
  b.color(color, M.PAINT); F.box(s, 0.03, rise + 1.32, 1.24, 0.08, 2.3); b.color('0a0c0e', M.GLASS); F.box(s, 0.075, rise + 1.75, 0.62, 0.01, 1.05); F.box(s, 0.075, rise + 2.4, 1.1, 0.01, 0.22);
  b.color('c8963c', M.METAL); F.box(s - 0.48, 0.09, rise + 1.15, 0.05, 0.05, 0.05);
  b.color(iron, M.PAINT);
  for (const k of [-1, 1]) {
    const e = s + k * (w / 2 + 0.03), top = F.at(e, 0.3, rise + 1.05), low = F.at(e, deep + 0.35, y0 + 0.98);
    b.tube([top, low], 0.022, 5, false); b.tube([low, F.at(e, deep + 0.35, y0)], 0.035, 5, false);
    for (let i = 1; i < 7; i++) { const t = i / 7, a = F.at(e, lerp(0.3, deep + 0.35, t), lerp(rise, y0, t)); bars.color(iron, M.PAINT).tube([a, [a[0], a[1] + 1.02, a[2]]], 0.009, 3, false); }
  }
}

function fence(b, bars, iron, F, s0, s1, o) {
  if (s1 - s0 < 0.8) return;
  b.tube([F.at(s0, o, KERB + 0.95), F.at(s1, o, KERB + 0.95)], 0.016, 4, false).tube([F.at(s0, o, KERB + 0.16), F.at(s1, o, KERB + 0.16)], 0.012, 4, false);
  bars.color(iron, M.PAINT); for (let s = s0; s <= s1; s += 0.24) { const p = F.at(s, o, KERB); bars.tube([p, [p[0], KERB + 1.06, p[2]]], 0.0085, 3, false); }
}

function fireEscape(b, bars, F, L, r) {
  const mid = F.len / 2, w = Math.min(4.2, F.len - 1.4), o = 1.05;
  const c = r.pick(['17181a', '1c1d1f', '3a2a22', '2b2d2c']); b.color(c, M.PAINT); bars.color(c, M.PAINT);
  for (let i = 0; i < Math.min(L.rows, 7); i++) {
    const y = L.base + i * L.fh + L.sill - 0.22;
    F.box(mid, o / 2, y, w, o, 0.05);
    for (const h of [0.5, 0.92]) b.tube([F.at(mid - w / 2, 0, y + h), F.at(mid - w / 2, o, y + h), F.at(mid + w / 2, o, y + h), F.at(mid + w / 2, 0, y + h)], 0.018, 3, false);
    for (let k = 0; k <= 9; k++) { const p = F.at(mid - w / 2 + (k / 9) * w, o, y); bars.tube([p, [p[0], y + 0.92, p[2]]], 0.01, 3, false); }
    if (i + 1 < L.rows) { // the stair to the next landing
      const dir = i % 2 ? 1 : -1, a = F.at(mid - dir * w * 0.36, 0.55, y), c = F.at(mid + dir * w * 0.3, 0.55, y + L.fh);
      for (const z of [-0.25, 0.25]) { const f = [F.nx * z, 0, F.nz * z]; b.tube([[a[0] + f[0], a[1], a[2] + f[2]], [c[0] + f[0], c[1], c[2] + f[2]]], 0.026, 4, false); }
      for (let k = 1; k < 8; k++) { const t = k / 8; b.box(lerp(a[0], c[0], t), lerp(a[1], c[1], t), lerp(a[2], c[2], t), 0.2, 0.02, 0.5, F.dx, F.dz); }
    } else for (const z of [-0.2, 0.2]) b.tube([F.at(mid + z, 0.25, y), F.at(mid + z, 0.05, Math.min(y + L.fh + 1, L.top))], 0.018, 4, false);
  }
  const y = L.base + L.sill - 0.22; for (const z of [-0.2, 0.2]) b.tube([F.at(mid + 0.9 + z, o, y), F.at(mid + 0.9 + z, o, y - 1.7)], 0.018, 4, false);
}

function shopFront(b, F, seed, r, signs) {
  const n = Math.max(1, Math.floor(F.len / 5.6 + 0.5)), sw = F.len / n;
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) * sw, half = sw / 2 - 0.16, sign = r.int(SHOP_SIGNS), wide = Math.min(half, 2.9);
    signs.push({ x: F.at(s, 2, 0)[0], z: F.at(s, 2, 0)[2], sign });
    b.color(r.pick(['1b1c1e', '2a2a2c', '3a3029', '24332b']), M.PAINT); F.box(s, 0.09, 3.67, half * 2, 0.18, 0.92);
    b.color('ffffff', M.SIGN); F.panel(s - wide, s + wide, 3.3, 4.03, 0.187, signUV(sign));
    if (r() < 0.42) { // awning
      const c = r.pick(C.awnings), y = 3.2, d = 1.25, a = (k, o, h) => F.at(s + k * half * 0.96, o, h);
      b.color(c, M.LEAFY).quad(a(-1, 0.15, y), a(1, 0.15, y), a(1, d, y - 0.62), a(-1, d, y - 0.62)).quad(a(-1, d, y - 0.62), a(1, d, y - 0.62), a(1, d, y - 0.86), a(-1, d, y - 0.86), undefined, [F.nx, 0, F.nz]);
      for (const k of [-1, 1]) b.quad(a(k, 0.15, y), a(k, d, y - 0.62), a(k, 0.15, y - 0.62), a(k, 0.15, y - 0.62));
    } else if (r() < 0.35) { // a sign that hangs over the pavement
      const e = s + half * 0.8, c = F.at(e, 0.72, 3.0), uv = signUV(sign); b.color('17181a', M.PAINT).box(c[0], c[1], c[2], 0.07, 0.3, 1.15, F.dx, F.dz);
      b.color('ffffff', M.SIGN); for (const k of [-1, 1]) { const p = (o, y) => { const v = F.at(e + k * 0.04, o, y); return v; }; b.quad(p(0.17, 2.87), p(1.27, 2.87), p(1.27, 3.13), p(0.17, 3.13), k > 0 ? [uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]] : [uv[2], uv[1], uv[0], uv[1], uv[0], uv[3], uv[2], uv[3]], [F.dx * k, 0, F.dz * k]); }
    }
    if (r() < 0.3) { b.color(r.pick(['8a5a34', '3a4a3a', '9a9c9e']), M.WOOD); F.box(s - half * 0.5, 0.42, KERB + 0.23, 1.3, 0.38, 0.08); F.box(s - half * 0.5 - 0.5, 0.42, KERB + 0.1, 0.08, 0.34, 0.2); F.box(s - half * 0.5 + 0.5, 0.42, KERB + 0.1, 0.08, 0.34, 0.2); }
    else if (r() < 0.35) { const c = F.at(s + half * 0.55, 0.45, KERB); b.color('6a4a36', M.STONE).lathe(c[0], c[1], c[2], [[0.16, 0], [0.24, 0.42], [0.2, 0.42]], 8); b.color(r.pick(['2f431c', '3d4a1f', '4a4a22']), M.LEAFY).sphere(c[0], c[1] + 0.68, c[2], 0.34, 0.38, 8); }
  }
}

/** A row of bushes: loose leaves around nothing, like a crown without a tree. */
function shrubs(fine, F, s0, s1, o, r) {
  const green = [[0.045, 0.07, 0.018], [0.06, 0.08, 0.022], [0.09, 0.09, 0.028]];
  for (let s = s0; s < s1; s += 0.11) { const h = 0.75 + 0.35 * Math.sin(s * 1.7 + s0), a = F.at(s, o + r.range(-0.22, 0.22), KERB + 0.35 + r() * h), e = r() * TAU, u = r.range(0.08, 0.14), k = clamp((a[1] - 0.4) / h), c = r.pick(green), t = r.range(-0.6, 0.6);
    fine.color(c.map((v) => Math.sqrt(v * (0.35 + 0.9 * k))), M.LEAFY).quad([a[0] - Math.cos(e) * u, a[1], a[2] - Math.sin(e) * u], [a[0], a[1] - u, a[2] + t * u], [a[0] + Math.cos(e) * u, a[1] + u * t, a[2] + Math.sin(e) * u], [a[0], a[1] + u, a[2] - t * u], undefined, norm3([F.nx, 0.8 + t, F.nz])); }
}
/** Two leaves with a rail, a kick plate and handles, a light above them and a step in front. */
function entrance(b, F, s, r) {
  const c = r.pick(['3a2a1e', '1f2a24', '4a1d18', '2b2d30', '5a4630', '27313d']), solid = r() < 0.4; b.color('0a0c0e', M.GLASS); F.box(s, 0.0, 1.55, 1.85, 0.04, 2.7); b.color(c, M.PAINT);
  for (const [y, h] of [[2.3, 0.1], [2.86, 0.09], [0.24, 0.3], [1.12, 0.12]]) F.box(s, 0.045, y, 1.85, 0.07, h); for (const k of [-0.89, -0.05, 0.05, 0.89]) F.box(s + k, 0.045, 1.25, 0.09, 0.07, 2.1);
  if (solid) for (const k of [-0.47, 0.47]) { F.box(s + k, 0.02, 1.25, 0.8, 0.05, 2.0); for (const [y, h] of [[0.66, 0.6], [1.72, 0.9]]) { F.box(s + k, 0.05, y, 0.6, 0.04, h); } }
  b.color('9a7a42', M.METAL); for (const k of [-0.13, 0.13]) F.box(s + k, 0.12, 1.12, 0.03, 0.04, 0.34); b.color('8d8779', M.STONE); F.box(s, 0.35, KERB + 0.05, 2.5, 0.75, 0.12);
  const l = F.at(s + 1.35, 0.1, 2.25); glow(b, 'e8cf9a', 0.25, 2.6, () => b.box(...l, 0.14, 0.26, 0.14)); b.color('77756c', M.PAINT); F.box(s - 1.4, 0.05, 1.45, 0.2, 0.05, 0.34);
}
function building(b, bars, fine, B, block, city, signs) {
  const r = rng(B.seed * 131 + Math.round(B.poly[0].x * 3)), t = B.tiers[0], y1 = t.y1, st = t.style ?? B.style, grey = (B.color[0] + B.color[1] + B.color[2]) / 3, trim = B.color.map((c) => Math.min(1, lerp(grey, c, 0.35) * 0.5 + 0.24));
  const iron = r.pick(C.iron), capColor = st <= STYLE.TENEMENT ? r.pick([[0.24, 0.2, 0.17], [0.2, 0.28, 0.24], trim, trim]) : trim;
  t.poly.forEach((p, i) => {
    const q = t.poly[(i + 1) % t.poly.length];
    if (p.t === -1) return;
    const F = wallFrame(b, p, q), T = wallFrame(fine, p, q); if (F.len < 3) return;
    const L = layout(st, B.shop, t.y0, y1, F.len); L.top = y1;
    if (st <= STYLE.PREWAR && y1 < 45) {
      b.color(capColor, M.STONE); const o = st === STYLE.PREWAR ? 0.4 : 0.52; F.box(F.len / 2, o / 2 - 0.06, y1 - 0.12, F.len, o + 0.1, 0.24); F.box(F.len / 2, o / 4, y1 - 0.38, F.len, o / 2, 0.3); F.ledge(0, F.len, y1 - 1.02, y1 - 0.9, 0.12);
      for (let s = 0.4; s < F.len; s += F.len / Math.max(2, Math.round(F.len / 1.1))) F.box(s, o * 0.42, y1 - 0.62, 0.17, o * 0.8, 0.36);
    }
    if (st <= STYLE.TENEMENT && L.rows < 8) {
      fine.color(trim, M.STONE);
      for (let row = 0; row < L.rows; row++) for (let k = 0; k < L.bays; k++) { const s = (k + 0.5) * L.bw, y = L.base + row * L.fh; T.ledge(s - L.half - 0.09, s + L.half + 0.09, y + L.sill - 0.13, y + L.sill, 0.1); if (row || st) T.ledge(s - L.half - 0.12, s + L.half + 0.12, y + L.head, y + L.head + 0.2, 0.07); }
    }
    if (B.shop) shopFront(b, F, B.seed, r, signs);
    else if (st === STYLE.ROW) {
      const s = (Math.floor(L.bays * (B.seed % 2 ? 0.2 : 0.8)) + 0.5) * L.bw;
      if (F.len < 14 && p.t !== -2) { stoop(b, bars, F, s, r, trim, iron); b.color(iron, M.PAINT); fence(b, bars, iron, F, 0.1, s - 0.95, 1.35); fence(b, bars, iron, F, s + 0.95, F.len - 0.1, 1.35); }
    } else if (p.t !== -2) { // an entrance with a canopy, and beside it a low wall with a railing and shrubs
      const s = F.len / 2; if (F.len > 9 && r() < 0.42) for (const [e0, e1] of [[0.25, s - 1.9], [s + 1.9, F.len - 0.25]]) {
        if (e1 - e0 < 1.6) continue; const m = (e0 + e1) / 2, l = e1 - e0; b.color(trim, M.STONE); F.box(m, 0.78, KERB + 0.22, l, 0.24, 0.44); F.box(m, 0.78, KERB + 0.47, l + 0.06, 0.32, 0.07);
        for (const e of [e0 + 0.18, e1 - 0.18]) { F.box(e, 0.78, KERB + 0.72, 0.36, 0.36, 1.44); F.box(e, 0.78, KERB + 1.47, 0.46, 0.46, 0.09); }
        b.color(iron, M.PAINT); F.box(m, 0.78, KERB + 1.22, l - 0.5, 0.035, 0.035); bars.color(iron, M.PAINT); for (let k = e0 + 0.5; k < e1 - 0.4; k += 0.28) { const c = F.at(k, 0.78, KERB + 0.5), n = [F.nx, 0, F.nz], w = [F.dx * 0.011, F.dz * 0.011]; bars.quad([c[0] - w[0], c[1], c[2] - w[1]], [c[0] + w[0], c[1], c[2] + w[1]], [c[0] + w[0], c[1] + 0.82, c[2] + w[1]], [c[0] - w[0], c[1] + 0.82, c[2] - w[1]], undefined, n); }
        shrubs(fine, F, e0 + 0.4, e1 - 0.4, 0.36, r);
      } b.color(trim, M.STONE); F.box(s - 1.05, 0.08, 1.55, 0.28, 0.26, 2.8); F.box(s + 1.05, 0.08, 1.55, 0.28, 0.26, 2.8); F.box(s, 0.1, 3.05, 2.6, 0.3, 0.32); entrance(b, F, s, r);
      if (st >= STYLE.PREWAR && F.len > 12) { b.color(r.pick(['23402f', '4a1f22', '1f2c47']), M.LEAFY); F.box(s, 1.6, 2.85, 1.9, 3, 0.12); F.box(s, 3.1, 2.72, 1.9, 0.04, 0.3); b.color('b08a45', M.METAL); for (const k of [-1, 1]) b.tube([F.at(s + k * 0.86, 3, KERB), F.at(s + k * 0.86, 3, 2.8)], 0.03, 6, false); }
    }
    if (st === STYLE.TENEMENT && F.len > 5 && r() < 0.72) fireEscape(b, bars, F, L, r);
    if (st >= STYLE.TENEMENT && st <= STYLE.PREWAR && L.rows < 8) { b.color('c8c9c6', M.PAINT); for (let row = 0; row < L.rows; row++) for (let k = 0; k < L.bays; k++) if (r() < 0.07) F.box((k + 0.5) * L.bw, 0.2, L.base + row * L.fh + L.sill + 0.22, 0.62, 0.5, 0.42); }
    if (block.hood === 'Times Square' && F.len > 9 && p.t >= 0 && city.roads[p.t].kind !== 'street') for (let y = 6.5; y < Math.min(y1 - 3, 52);) {
      const h = r.range(6, 13), w = Math.min(F.len - 1, h * r.range(0.9, 1.9)), top = Math.min(y + h, y1 - 1), s = r.range(w / 2, F.len - w / 2);
      if (top - y > 3) { b.color('0c0d0f', M.PAINT); F.box(s, 0.35, (y + top) / 2, w + 0.5, 0.6, top - y + 0.5); b.color('ffffff', M.SCREEN); F.panel(s - w / 2, s + w / 2, y, top, 0.67, adUV(r.int(8))); }
      y += h + r.range(0.6, 2.5);
    }
  });
}

function lampPost(b, x, z, dx, dz, lamps) { // dx, dz points at the road
  b.color(C.lampPost, M.PAINT).lathe(x, KERB, z, [[0.2, 0], [0.2, 0.12], [0.13, 0.3], [0.105, 1.1], [0.075, 1.2], [0.055, 7.6]], 8);
  b.tube([[x, 7.5, z], [x + dx * 0.5, 8.1, z + dz * 0.5], [x + dx * 1.5, 8.35, z + dz * 1.5], [x + dx * 2.1, 8.33, z + dz * 2.1]], [0.05, 0.045, 0.04, 0.035], 6);
  b.box(x + dx * 2.4, 8.33, z + dz * 2.4, 0.8, 0.13, 0.3, dx, dz); b.color('ffe9c4', M.LAMP).box(x + dx * 2.42, 8.25, z + dz * 2.42, 0.6, 0.05, 0.22, dx, dz);
  lamps.push([x + dx * 2.4, 8.1, z + dz * 2.4]);
}

function lightHead(b, x, y, z, dx, dz, phase) { // three lamps facing (dx, dz), and the same behind
  b.color(C.signalBody, M.PAINT).box(x, y, z, 0.32, 1.02, 0.3, -dz, dx);
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) {
    const cx = x + dx * k * 0.165, cz = z + dz * k * 0.165, cy = y + 0.32 - i * 0.32, sx = -dz * 0.105, sz = dx * 0.105;
    b.color('ffffff', M.SIGNAL).quad([cx - sx, cy - 0.105, cz - sz], [cx + sx, cy - 0.105, cz + sz], [cx + sx, cy + 0.105, cz + sz], [cx - sx, cy + 0.105, cz - sz], [i, phase, i, phase, i, phase, i, phase], [dx * k, 0, dz * k]);
    b.color('b98812', M.PAINT).box(x + dx * k * 0.24, cy + 0.12, z + dz * k * 0.24, 0.26, 0.02, 0.17, -dz, dx);
  }
}

function corner(b, city, block, i, names) {
  const n = block.curb.length, p = block.curb[i], A = city.roads[block.curb[(i + n - 1) % n].t], B = city.roads[p.t];
  if (!A || !B || A === B || A.ring || B.ring) return;
  const o = block.curb[(i + n - 1) % n], q = block.curb[(i + 1) % n], la = Math.hypot(o.x - p.x, o.z - p.z), lb = Math.hypot(q.x - p.x, q.z - p.z);
  if (la < 12 || lb < 12) return;
  const ax = (o.x - p.x) / la, az = (o.z - p.z) / la, bx = (q.x - p.x) / lb, bz = (q.z - p.z) / lb; // back along each kerb
  let near = null, bd = 60; for (const f of block.face) { const d = Math.hypot(f.x - p.x, f.z - p.z); if (d < bd) { bd = d; near = f; } }
  const node = near && city.nodes.find((k) => k.x === near.x && k.z === near.z);
  const x = p.x + (ax + bx) * 1.25, z = p.z + (az + bz) * 1.25, plate = (name, dx, dz, y) => {
    const uv = names.uv(name), cx = x + dx * 0.52, cz = z + dz * 0.52; b.color(C.streetSign, M.PAINT).box(cx, y, cz, 0.94, 0.17, 0.02, dx, dz);
    for (const k of [-1, 1]) { const nx = -dz * k, nz = dx * k, e = (s, h) => [cx + dx * s + nx * 0.013, y + h, cz + dz * s + nz * 0.013], f = k; b.color('ffffff', M.STREETSIGN).quad(e(-0.46 * f, -0.08), e(0.46 * f, -0.08), e(0.46 * f, 0.08), e(-0.46 * f, 0.08), [uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]], [nx, 0, nz]); }
  };
  if (node && hasSignal(city, node)) {
    const phase = phaseOf(node.x, node.z), group = (r, dz) => (Math.abs(dz) > 0.7 ? 0 : 1) + phase, reach = Math.min(4.6, B.w * 0.36);
    b.color(C.signalPole, M.PAINT).lathe(x, KERB, z, [[0.2, 0], [0.17, 0.2], [0.09, 0.4], [0.075, 5.6]], 8);
    b.tube([[x, 5.4, z], [x - ax * reach, 5.75, z - az * reach]], [0.05, 0.035], 6, false);
    lightHead(b, x - ax * reach, 5.2, z - az * reach, bx, bz, group(B, bz)); lightHead(b, x - bx * 0.34, 3.4, z - bz * 0.34, ax, az, group(A, az));
    b.color('1b1c1e', M.PAINT).box(x + bx * 0.24, 2.5, z + bz * 0.24, 0.42, 0.42, 0.24, bx, bz);
    const w = (dx, dz, k) => { const cx = x + bx * 0.24 + dx * 0.216, cz = z + bz * 0.24 + dz * 0.216, sx = -dz * 0.15, sz = dx * 0.15, g = phase + 1; b.color('ffffff', M.SIGNAL).quad([cx - sx, 2.36, cz - sz], [cx + sx, 2.36, cz + sz], [cx + sx, 2.64, cz + sz], [cx - sx, 2.64, cz - sz], [k, g, k, g, k, g, k, g], [dx, 0, dz]); }; w(-bx, -bz, 5);
  } else b.color(C.signPost, M.PAINT).lathe(x, KERB, z, [[0.035, 0], [0.035, 3.3]], 6);
  plate(A.name, ax, az, 3.12); plate(B.name, bx, bz, 2.92);
}

// ---------------------------------------------------------------- what a New York pavement is full of

/** Scaffolding with a plank roof over the pavement, put up for repairs and left for years. */
function shed(b, F, r) {
  const n = Math.max(2, Math.round((F.len - 0.6) / 2.6)), y = 3.15, d = 2.7, at = (i) => 0.3 + (i / n) * (F.len - 0.6), paint = r.pick(C.shed);
  b.color('6d6f70', M.METAL);
  for (let i = 0; i <= n; i++) for (const o of [0.3, d - 0.1]) b.tube([F.at(at(i), o, KERB), F.at(at(i), o, y)], 0.032, 5, false);
  for (const o of [0.3, d - 0.1]) b.tube([F.at(0.3, o, 2.5), F.at(F.len - 0.3, o, 2.5)], 0.025, 4, false);
  for (let i = 0; i < n; i += 2) b.tube([F.at(at(i), d - 0.1, 0.9), F.at(at(i + 1), d - 0.1, 2.5)], 0.02, 4, false).tube([F.at(at(i), d - 0.1, 2.5), F.at(at(i + 1), d - 0.1, 0.9)], 0.02, 4, false);
  b.color('8a6f4c', M.WOOD); F.box(F.len / 2, d / 2, y + 0.06, F.len, d, 0.12);
  b.color(paint, M.PAINT); F.box(F.len / 2, d + 0.02, y + 0.6, F.len, 0.05, 1.1);
}
function bags(b, F, s, r) {
  for (let i = r.range(4, 11) | 0; i > 0; i--) {
    const k = r.range(0.24, 0.36), a = F.at(s + r.range(-1.1, 1.1), -0.62 + r.range(-0.22, 0.22), KERB + k * 0.62 + (i % 3 ? 0 : 0.3)), n = b.vc; b.color(r() < 0.85 ? C.bagBlack : C.bagClear, M.RUBBER).sphere(...a, k, k * 0.74, 9);
    for (let j = n; j < b.vc; j++) { const f = b.f, o = j * 7, h = Math.sin(f[o] * 71 + f[o + 1] * 113 + f[o + 2] * 57), up = clamp((f[o + 1] - a[1]) / k); f[o] += (a[0] - f[o]) * (up ** 3 * 0.7 + h * 0.13); f[o + 2] += (a[2] - f[o + 2]) * (up ** 3 * 0.7 - h * 0.13); f[o + 1] += up ** 4 * 0.12 + h * 0.03; } // tied at the neck, dented by what is inside
  }
}
function pole(b, p) {
  b.color(C.pole, M.WOOD).lathe(p[0], KERB, p[2], [[0.17, 0], [0.15, 3], [0.11, 9.4]], 7);
  b.box(p[0], 8.9, p[2], 2.1, 0.12, 0.1, p[3], p[4]).box(p[0], 8.1, p[2], 1.5, 0.1, 0.09, p[3], p[4]); b.color('6f7376', M.METAL).lathe(p[0] + p[3] * 0.34, 6.9, p[2] + p[4] * 0.34, [[0.2, 0], [0.22, 0.8], [0.05, 0.86]], 7);
}
function wires(bars, p, q) {
  bars.color('121212', M.RUBBER);
  for (const [o, y, sag] of [[-0.95, 8.98, 0.55], [0.95, 8.98, 0.6], [-0.65, 8.17, 0.8], [0.65, 8.17, 0.75], [0.1, 6.7, 0.95]]) {
    const at = (t) => [p[0] + (q[0] - p[0]) * t + p[3] * o, y - sag * 4 * t * (1 - t), p[2] + (q[2] - p[2]) * t + p[4] * o];
    bars.tube([at(0), at(0.25), at(0.5), at(0.75), at(1)], y < 7 ? 0.032 : 0.016, 3, false);
  }
}
const ORANGE = C.workOrange, PALE = C.workPale;
function barrel(b, x, z) { [[0.31, 0.3, ORANGE], [0.29, 0.285, PALE], [0.285, 0.275, ORANGE], [0.275, 0.265, PALE], [0.262, 0.25, ORANGE]].forEach(([p, q, c], i) => { b.color(c, M.PAINT).lathe(x, 0.05 + i * 0.185, z, [[p, 0], [q, 0.185]], 12); }); b.color(C.rubber, M.RUBBER).lathe(x, 0, z, [[0.38, 0], [0.36, 0.06], [0.3, 0.07]], 12); b.color(ORANGE, M.PAINT).lathe(x, 0.975, z, [[0.25, 0], [0.2, 0.03], [0, 0.04]], 12).box(x, 1.05, z, 0.16, 0.1, 0.04); }
function cone(b, x, z) { b.color(C.rubber, M.RUBBER).box(x, 0.02, z, 0.36, 0.04, 0.36); [[0.14, 0.1, 0, ORANGE, 0.24], [0.1, 0.075, 0.24, PALE, 0.15], [0.075, 0.03, 0.39, ORANGE, 0.3]].forEach(([p, q, y, c, h]) => { b.color(c, M.PAINT).lathe(x, 0.04 + y, z, [[p, 0], [q, h]], 9); }); }
/** A plastic barrier, two metres of it, along the frame F. */
function barrier(b, F, s, o) {
  for (const [y, h, c] of [[0.24, 0.16, ORANGE], [0.52, 0.1, ORANGE], [0.95, 0.2, PALE]]) { b.color(c, M.PAINT); F.box(s, o, y, 1.95, 0.07, h); }
  b.color(ORANGE, M.PAINT); for (let i = 0; i < 9; i++) F.box(s - 0.92 + i * 0.23, o, 0.58, i % 8 ? 0.05 : 0.09, 0.05, 0.9); for (const k of [-0.7, 0.7]) F.box(s + k, o, 0.04, 0.1, 0.6, 0.08);
  for (let i = 0; i < 4; i++) F.box(s - 0.72 + i * 0.48, o, 0.95, 0.2, 0.075, 0.2);
}
/** A yellow diamond on a post, facing along the road both ways. */
function diamond(b, F, s, o, y = 2.35, color = C.warning) {
  const c = F.at(s, o, 0); b.color(C.signPost, M.PAINT).tube([[c[0], 0, c[2]], [c[0], y + 0.4, c[2]]], 0.035, 5, false);
  for (const [k, r, col] of [[0.045, 0.53, C.warningInk], [0.05, 0.49, color]]) for (const f of [-1, 1]) { const p = (a, h) => F.at(s + f * k, o + a, y + h); b.color(col, M.MATTE).quad(p(0, -r), p(r, 0), p(0, r), p(-r, 0), undefined, [F.dx * f, 0, F.dz * f]); }
  b.color(C.warningInk, M.MATTE); for (const f of [-1, 1]) for (const [a, h, w, t] of [[0, 0.02, 0.05, 0.4], [0.09, 0.14, 0.2, 0.05], [-0.08, -0.06, 0.18, 0.05]]) F.box(s + f * 0.055, o + a, y + h, 0.004, w, t);
}
/** A bin of upright slats that lean out at the top. */
function bin(b, bars, a, r) {
  const [x, y, z] = a, c = r.pick(C.bins); b.color('0c0d0d', M.MATTE).lathe(x, y + 0.05, z, [[0.22, 0], [0.25, 0.7], [0, 0.66]], 10);
  b.color(c, M.PAINT).lathe(x, y + 0.02, z, [[0.27, 0], [0.27, 0.05]], 14).lathe(x, y + 0.42, z, [[0.292, 0], [0.292, 0.04]], 14);
  for (let i = 0; i < 18; i++) { const t = i / 18 * TAU, p = (q, h) => [x + Math.cos(t) * q, y + h, z + Math.sin(t) * q]; const w = [-Math.sin(t) * 0.02, Math.cos(t) * 0.02], e = (v, k) => [v[0] + w[0] * k, v[1], v[2] + w[1] * k], n = [Math.cos(t), 0, Math.sin(t)], [l, m, h] = [p(0.265, 0.02), p(0.29, 0.72), p(0.36, 0.92)]; bars.color(c, M.PAINT).quad(e(l, -1), e(l, 1), e(m, 1), e(m, -1), undefined, n).quad(e(m, -1), e(m, 1), e(h, 1), e(h, -1), undefined, n); }
  if (r() < 0.6) for (let i = 0; i < 4; i++) b.color(r.pick(['b9b2a0', '7a5a38', 'a02a20', 'd8d4c8']), M.MATTE).box(x + r.range(-0.12, 0.12), y + 0.78, z + r.range(-0.12, 0.12), 0.13, 0.12, 0.1, Math.cos(i), Math.sin(i));
}
/** Stand something at a, its front (-z) turned to (dx, dz), a little off true. */
const askew = (a, dx, dz, r, turn, lean) => mul(translate(...a), mul(rotY(Math.atan2(-dx, -dz) + r.range(-turn, turn)), rotZ(r.range(-lean, lean))));
/** A fire hydrant: big outlet to the road, two small ones at the sides. Some have lost a cap. */
function hydrant(b, bars, a, r, dx, dz) {
  const m = askew(a, dx, dz, r, 0.35, 0.03), c = r.pick(C.hydrants), side = r() < 0.5 ? 1 : -1, lost = r() < 0.4; b.at(m); bars.at(m);
  b.color(c, M.PAINT).lathe(0, 0, 0, [[0.17, 0], [0.165, 0.04], [0.1, 0.07], [0.1, 0.53], [0.14, 0.55]], 8).tube([[0, 0.42, -0.08], [0, 0.42, -0.2]], 0.075, 6);
  b.color(r.pick(C.hydrantCaps), M.PAINT).lathe(0, 0, 0, [[0.14, 0.55], [0.14, 0.59], [0.1, 0.69], [0.035, 0.76]], 8); bars.color(c, M.PAINT).box(0, 0.785, 0, 0.07, 0.07, 0.07, 1, 0, 1);
  for (const k of [-1, 1]) {
    const open = lost && k === side; bars.color(c, M.PAINT).tube([[k * 0.08, 0.44, 0], [k * (open ? 0.155 : 0.18), 0.44, 0]], 0.05, 6, !open);
    if (open) bars.color(C.iron[0], M.MATTE).quad([k * 0.14, 0.405, -0.035], [k * 0.14, 0.405, 0.035], [k * 0.14, 0.475, 0.035], [k * 0.14, 0.475, -0.035], undefined, [k, 0, 0]);
  }
  b.at(null); bars.at(null);
}
/** A steel box that sells newspapers: a door with a window, a coin box on one side, no lettering. */
function newsBox(b, bars, a, r, dx, dz) {
  const m = askew(a, dx, dz, r, 0.12, 0.02), c = r.pick(C.newsBoxes), front = (color, mat, x0, x1, y0, y1, z) => bars.color(color, mat).quad([x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], [1, 0, 1, 0, 1, 1, 1, 1], [0, 0, -1]); b.at(m); bars.at(m); // u = 1 gives glass its rubber edge
  b.color(C.iron[0], M.PAINT).box(0, 0.02, 0, 0.42, 0.04, 0.36, 1, 0, 1).box(0, 0.2, 0, 0.2, 0.34, 0.2, 1, 0, 1); b.color(c, M.PAINT).box(0, 0.72, 0, 0.48, 0.72, 0.42).box(0.12, 1.15, 0.05, 0.2, 0.14, 0.28, 1, 0, 1);
  front(C.iron[0], M.GLASS, -0.19, 0.19, 0.62, 1.02, -0.214);
  if (r() < 0.75) { front(C.newsPaper, M.MATTE, -0.15, 0.13, 0.64, 0.88, -0.219); front(C.newsInk, M.MATTE, -0.13, 0.11, 0.82, 0.855, -0.223); front(C.newsInk, M.MATTE, -0.13, 0.0, 0.67, 0.79, -0.223); } // not yet sold out
  bars.color(C.steel, M.METAL).box(0, 0.575, -0.222, 0.2, 0.03, 0.025); front(C.steel, M.METAL, 0.07, 0.17, 1.11, 1.18, -0.094);
  if (r() < 0.5) { const t = r.range(-0.4, 0.4); bars.color(C.newsPaper, M.MATTE).box(-0.11, 1.09, 0.02, 0.19, 0.02, 0.28, Math.cos(t), Math.sin(t), 1); } // one left on top
  b.at(null); bars.at(null);
}
function boxes(b, F, s, r) { // cardboard, flattened and not
  for (let i = r.range(2, 5) | 0; i > 0; i--) { const w = r.range(0.3, 0.6), h = r.range(0.15, 0.42), t = r.range(-0.4, 0.4), a = F.at(s + r.range(-0.7, 0.7), -0.75 + r.range(-0.25, 0.2), KERB + h / 2), c = Math.cos(t), d = Math.sin(t); b.color(r.pick(['7d5f3e', '8b6c48', '6d5236']), M.WOOD).box(...a, w, h, w * 0.7, F.dx * c - F.dz * d, F.dz * c + F.dx * d); }
}
/** A hole in the road that somebody means to come back to: about eleven metres from s on. */
function roadworks(b, F, s, r) {
  for (let i = 0; i < 4; i++) { const a = F.at(s + 0.8 + i * 3.1 + r.range(-0.3, 0.3), 2.35 + r.range(-0.12, 0.12), 0); barrel(b, a[0], a[2]); }
  for (let i = 0; i < 4; i++) barrier(b, F, s + 1.6 + i * 2.15, 1.75 + r.range(-0.06, 0.06));
  for (const e of [-1.2, 11.4, 12.9]) { const a = F.at(s + e, 1.4 + r.range(0, 0.9), 0); cone(b, a[0], a[2]); }
  diamond(b, F, s - 2.2, 1.3, 1.75, C.workSign);
  b.color('5a4a38', M.STONE); for (let i = 0; i < 14; i++) { const k = r.range(0.06, 0.2), a = F.at(s + r.range(2, 8), r.range(0.5, 1.3), k * 0.3); b.box(...a, k * 1.5, k, k, Math.cos(i * 2.4), Math.sin(i * 2.4)); }
}
/** Paper, cups and cartons, mostly in the gutter. */
function litter(fine, F, r) {
  const at = (n, o, size, colors, curl) => { for (; n > 0; n--) { const a = F.at(r.range(3, F.len - 3), o(), 0), y = 0, u = r.range(...size), e = r() * TAU, c = Math.cos(e) * u, d = Math.sin(e) * u; fine.color(r.pick(colors), M.LEAFY).quad([a[0] - c, y + 0.01, a[2] - d], [a[0] - d * 0.7, y + curl * r(), a[2] + c * 0.7], [a[0] + c, y + 0.012, a[2] + d], [a[0] + d * 0.7, y + curl * r(), a[2] - c * 0.7], undefined, [0, 1, 0]); } };
  at(F.len * 1.2 | 0, () => 0.03 + 0.4 * r() ** 2.2, [0.025, 0.06], ['5a4426', '4a3820', '6b5430', '3a3122', '756040'], 0.05); // leaves and grit swept against the kerb
  at(F.len * 0.3 | 0, () => r.range(0.6, 4.5), [0.025, 0.055], ['6b5430', '4a3820', '8a6a34'], 0.05); // and some blown into the road
  for (let i = F.len * 0.09 | 0; i > 0; i--) { const u = r.range(0.035, 0.08), o = r() < 0.75 ? r.range(0.1, 0.6) : r.range(-1.6, -0.3), a = F.at(r.range(3, F.len - 3), o, 0), y = u * 0.45 + (o < 0 ? KERB : 0); fine.color(r.pick(['b3aa96', '8f7a5a', '8c2f28', '3d5a78', 'c4bdac']), M.MATTE).box(a[0], y + 0.005, a[2], u * 2, u * 0.8, u * 1.2, Math.cos(i), Math.sin(i)); }
}
function foodCart(b, F, s, r) {
  const o = -1.35, a = F.at(s, o, 0), hot = r.pick(['c8281f', 'e3a51c', '2456a8']);
  b.color('b9bdc0', M.METAL); F.box(s, o, KERB + 0.75, 2.1, 1, 0.75); F.box(s, o, KERB + 1.16, 2.3, 1.15, 0.05); b.color('8d9296', M.METAL); F.box(s - 0.5, o, KERB + 1.38, 0.9, 0.7, 0.4);
  b.color('ffffff', M.SIGN); F.panel(s - 0.95, s + 0.95, KERB + 0.5, KERB + 0.98, o + 0.51, signUV(r.int(SHOP_SIGNS)));
  for (const k of [-0.7, 0.7]) { const w = F.at(s + k, o + 0.42, KERB + 0.24); b.color('17181a', M.RUBBER).box(...w, 0.46, 0.46, 0.09, F.dx, F.dz); }
  b.color('8d9296', M.METAL).tube([[a[0], KERB + 1.1, a[2]], [a[0], 2.75, a[2]]], 0.025, 5, false);
  for (let i = 0; i < 8; i++) { const p = (i / 8) * TAU, q = ((i + 1) / 8) * TAU, e = (t) => [a[0] + Math.cos(t) * 1.45, 2.32, a[2] + Math.sin(t) * 1.45], m = [a[0], 2.82, a[2]], c = e(p), d = e(q); b.color(i % 2 ? 'e9e6dc' : hot, M.LEAFY).quad(m, d, c, m).quad(c, d, [d[0], 2.14, d[2]], [c[0], 2.14, c[2]]); }
}
/** Stairs down to the trains: railings, a sign, and two globes. */
function subway(b, F, s, line) {
  const w = 1.7, l = 4.6, o = -1.15; b.color('15181a', M.MATTE); b.quad(F.at(s - l / 2, o - w / 2, KERB + 0.02), F.at(s - l / 2, o + w / 2, KERB + 0.02), F.at(s + l / 2, o + w / 2, KERB + 0.02), F.at(s + l / 2, o - w / 2, KERB + 0.02), undefined, [0, 1, 0]);
  b.color('77736b', M.STONE); for (let i = 0; i < 6; i++) F.box(s + l / 2 - 0.2 - i * 0.32, o, KERB + 0.035 - i * 0.004, 0.05, w, 0.02);
  for (const k of [-1, 1]) { b.color('77736b', M.STONE); F.box(s, o + (k * w) / 2, KERB + 0.12, l, 0.16, 0.24); b.color(C.subway, M.PAINT); F.box(s, o + (k * w) / 2, KERB + 1.12, l, 0.06, 0.06); for (let i = 0; i <= 18; i++) b.tube([F.at(s - l / 2 + (i / 18) * l, o + (k * w) / 2, KERB + 0.2), F.at(s - l / 2 + (i / 18) * l, o + (k * w) / 2, KERB + 1.12)], 0.012, 3, false); }
  b.color(C.subway, M.PAINT); F.box(s - l / 2, o, KERB + 0.6, 0.06, w, 1.1);
  for (const k of [-1, 1]) { const g = F.at(s + l / 2, o + (k * w) / 2, KERB); b.color(C.subway, M.PAINT).tube([g, [g[0], 2.2, g[2]]], 0.05, 6, false); glow(b, k > 0 ? '2f9a55' : 'eef2ea', 0.35, 2.4, () => b.sphere(g[0], 2.36, g[2], 0.19, 0.19, 10)); }
  b.color('0b0b0c', M.PAINT); F.box(s + l / 2, o, 2.02, 0.06, w, 0.42); const bullets = ['e8302a', '2f56b0', 'f0a01e', '1c9650', 'f4cf2c'];
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) { b.color(bullets[(line + i) % 5], M.PAINT); const m = F.at(s + l / 2 + k * 0.034, o - 0.45 + i * 0.45, 2.02), f = [F.dx * k, 0, F.dz * k]; for (let j = 0; j < 10; j++) { const p = (t) => [m[0] + F.nx * Math.cos(t) * 0.14, m[1] + Math.sin(t) * 0.14, m[2] + F.nz * Math.cos(t) * 0.14]; b.quad(m, p((j / 10) * TAU), p(((j + 1) / 10) * TAU), m, undefined, f); } }
}
function flag(b, F, s, y) {
  const foot = F.at(s, 0.1, y), tip = F.at(s, 2.6, y + 1.5); b.color('d8d8d4', M.PAINT).tube([foot, tip], 0.03, 5, false);
  const at = (u, v) => { const o = lerp(2.5, 0.75, u), p = F.at(s + Math.sin(u * 5 + s) * 0.1 * (1 + v), o, y + 1.44 - (2.5 - o) * 0.577 - v * 1.15); return p; };
  for (let i = 0; i < 7; i++) for (let j = 0; j < 4; j++) { const u0 = j / 4, u1 = (j + 1) / 4, v0 = i / 7, v1 = (i + 1) / 7; b.color(j < 2 && i < 4 ? '1f2c5c' : i % 2 ? 'e6e3da' : 'a5242c', M.LEAFY).quad(at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1), undefined, [F.dx, 0, F.dz]); }
}
/** A black plate with a white arrow. It points the way the traffic goes. */
function oneWay(b, x, z, dx, dz) {
  b.color('101112', M.PAINT).box(x, 2.62, z, 0.9, 0.3, 0.02, dx, dz); b.color('eceae4', M.MATTE);
  for (const k of [-1, 1]) { const p = (s, h) => [x + dx * s - dz * k * 0.013, 2.62 + h, z + dz * s + dx * k * 0.013], n = [-dz * k, 0, dx * k]; b.quad(p(-0.38, -0.035), p(0.2, -0.035), p(0.2, 0.035), p(-0.38, 0.035), undefined, n).quad(p(0.2, -0.1), p(0.39, 0), p(0.39, 0), p(0.2, 0.1), undefined, n); }
}

/** A parking meter; its P faces both ways along the kerb. */
function parkingMeter(b, F, s) {
  const a = F.at(s, -0.5, KERB); b.color(C.meter, M.PAINT).lathe(...a, [[0.17, 0], [0.13, 0.12], [0.13, 0.98], [0.19, 1.04], [0.2, 1.3], [0.23, 1.36], [0.2, 1.42], [0, 1.44]], 6); b.color(C.meterGlass, M.GLASS).box(a[0] + F.nx * -0.17, a[1] + 1.17, a[2] + F.nz * -0.17, 0.16, 0.12, 0.03, F.dx, F.dz); b.color(C.meterInk, M.MATTE);
  for (const f of [-1, 1]) for (const [u, v, w, h] of [[-0.03, 0.8, 0.022, 0.17], [0.0, 0.874, 0.06, 0.022], [0.0, 0.8, 0.06, 0.022], [0.032, 0.837, 0.022, 0.07]]) { const c = [a[0] + F.dx * f * 0.14 + F.nx * u * f, a[1] + v, a[2] + F.dz * f * 0.14 + F.nz * u * f], n = [F.dx * f, 0, F.dz * f], x = F.nx * w / 2, z = F.nz * w / 2, k = h / 2; b.quad([c[0] - x, c[1] - k, c[2] - z], [c[0] + x, c[1] - k, c[2] + z], [c[0] + x, c[1] + k, c[2] + z], [c[0] - x, c[1] + k, c[2] - z], undefined, n); }
}
const bollard = (b, a) => b.color(C.bollard, M.PAINT).lathe(...a, [[0.085, 0], [0.085, 0.95], [0.05, 1.02], [0, 1.03]], 9);
/** No standing, in shapes instead of words. */
function kerbSign(b, F, s) { const a = F.at(s, -0.45, 0); b.color(C.signPost, M.PAINT).tube([[a[0], KERB, a[2]], [a[0], 2.5, a[2]]], 0.036, 5, false); b.color(C.signPlate, M.PAINT).box(a[0], 2.3, a[2], 0.3, 0.44, 0.06, F.dx, F.dz); b.color(C.signRed, M.PAINT).box(a[0], 2.43, a[2], 0.26, 0.1, 0.066, F.dx, F.dz).box(a[0], 2.2, a[2], 0.2, 0.03, 0.066, F.dx, F.dz); }
const steamStack = (b, a) => { for (let i = 0; i < 8; i++) b.color(i % 2 ? C.stackPale : C.stackOrange, M.PAINT).lathe(a[0], i * 0.36, a[2], [[i ? 0.2 : 0.3, 0], [0.2, i ? 0 : 0.12], [0.2, 0.36]], 14); };
function mailbox(b, F, s) { const a = F.at(s, -1, KERB); b.color(C.mailbox, M.PAINT).box(a[0], a[1] + 0.68, a[2], 0.55, 0.95, 0.5, F.dx, F.dz); b.at(null).box(a[0], a[1] + 0.1, a[2], 0.45, 0.2, 0.4, F.dx, F.dz); }
/** Build one block, stopping after each house, side and tree so that a ride can spread the work over many frames.
 *  Returns the mesh data and the lists that other parts of the scene need. */
export function* buildBlock(city, block, docks, names) {
  // Bars throw a shadow only close by, and fine things none.
  const b = new Builder(16000), bars = new Builder(8000), fine = new Builder(8000), out = { lamps: [], cars: [], signs: [], bikes: [], steam: [] }, c = block.curb, r = rng(hash2(c[0].x, c[0].z) ^ 0x77);
  for (const B of block.buildings || []) {
    building(b, bars, fine, B, block, city, out.signs); const t = B.tiers[0], k = hash2(B.poly[0].x + 9, B.poly[0].z) % 100, st = t.style ?? B.style;
    t.poly.forEach((p, i) => {
      if (!(p.t >= 0)) return; const F = wallFrame(b, p, t.poly[(i + 1) % t.poly.length]); if (F.len < 9) return;
      if (st >= STYLE.TENEMENT && k < 9) shed(b, F, r); else if (st >= STYLE.PREWAR && k > 82 && F.len > 14) for (const s of [-3, 0, 3]) flag(b, F, F.len / 2 + s, 6.4);
    });
    yield;
  }
  const mine = docks.filter((d) => d.block === block.id);
  const side = (p, i) => {
    corner(b, city, block, i, names);
    const q = c[(i + 1) % c.length], road = city.roads[p.t], F = wallFrame(b, p, q); // here "out" is towards the road
    if (!road || F.len < 18) return;
    for (let s = 13, k = 0; s < F.len - 9; s += 31, k++) { const a = F.at(s, -0.55, 0); lampPost(b, a[0], a[2], F.nx, F.nz, out.lamps); }
    let dig = -99; const big = road.w >= 14, shops = (block.buildings || []).some((B) => B.shop);
    if (!road.ring) {
      if (road.dir) { const e = hash2(p.x, p.z) % 2 ? 2.6 : F.len - 2.6, a = F.at(e, -0.5, 0), d = road.kind === 'avenue' ? [0, -road.dir] : [road.dir, 0], along = Math.sign(F.dx * d[0] + F.dz * d[1]) || 1; b.color(C.signPost, M.PAINT).tube([[a[0], KERB, a[2]], [a[0], 2.85, a[2]]], 0.04, 6, false); oneWay(b, a[0], a[2], F.dx * along, F.dz * along); }
      for (let s = 21; s < F.len - 12; s += 23) kerbSign(b, F, s);
      if (r() < 0.75) bags(b, F, r.range(12, F.len - 7), r); if (r() < 0.3) bags(b, F, r.range(12, F.len - 7), r);
      if (shops && big && r() < 0.45) foodCart(b, F, 9, r);
      if (shops && big && F.len > 50 && r() < 0.28) subway(b, F, F.len - 9.5, r.int(5));
      if (r() < (big ? 0.3 : 0.1)) { const a = F.at(r.range(8, F.len - 8), road.w * 0.3, 0.03); out.steam.push([...a, 5.5]); b.color('2b2826', M.METAL).lathe(a[0], 0.004, a[2], [[0.36, 0], [0.36, 0.012], [0, 0.012]], 16); }
      else if (big && r() < 0.2) { const a = F.at(6.4, 1.4, 0); steamStack(b, a); out.steam.push([a[0], 2.86, a[2], 8]); }
    }
    if (!road.ring) {
      litter(fine, F, r); if (road.w >= 9 && F.len > 40 && r() < 0.42) { dig = r.range(12, F.len - 24); roadworks(b, F, dig, r); }
      for (let s = r.range(8, 22); s < F.len - 7; s += r.range(14, 26)) { const k = r(); if (k < 0.34) bin(b, bars, F.at(s, -0.75, KERB), r); else if (k < 0.55) boxes(b, F, s, r); else if (k < 0.72) { const a = F.at(s, 0.35, 0); cone(b, a[0], a[2]); } else if (k < 0.86) { for (const e of [0, 1.3, 2.6]) bollard(b, F.at(s + e, -0.4, KERB)); } else diamond(b, F, s, -0.5); }
      if (shops) for (let s = 16; s < F.len - 9; s += 18) parkingMeter(b, F, s);
      if (!big && F.len > 40 && hash2(p.x, p.z) % 2 === 0) { // one side of a narrow street in two
        const n = Math.max(2, Math.round((F.len - 8) / 34) + 1), row = Array.from({ length: n }, (_, k) => [...F.at(4 + (k / (n - 1)) * (F.len - 8), -0.75, 0), F.nx, F.nz]);
        row.forEach((e, k) => { pole(b, e); if (k) wires(bars, row[k - 1], e); });
      }
    }
    if (r() < 0.6) { const a = F.at(F.len * 0.5 + r.range(-6, 6), -0.6, KERB); hydrant(b, bars, a, rng(hash2(a[0], a[2])), F.nx, F.nz); }
    if (r() < 0.7) bin(b, bars, F.at(4.6, -1, KERB), r);
    if (r() < 0.22) mailbox(b, F, 6.4);
    if (!road.ring && road.w >= 9) for (let s = 10; s < F.len - 12; s += 6.1) {
      if (r() > 0.74 || (s > dig - 6 && s < dig + 16) || mine.some((d) => d.side === i && Math.abs(d.s - s) < d.n * 0.45 + 4) || Math.abs(s - F.len / 2) < 1.5) continue;
      const a = F.at(s + r.range(-0.4, 0.4), 1.12, 0), k = r(), kind = k < 0.44 ? 0 : k < 0.84 ? 1 : k < 0.93 ? 2 : 3;
      out.cars.push({ x: a[0], z: a[2], yaw: Math.atan2(F.dx, -F.dz) + r.range(-0.015, 0.015), kind, tint: kind === 2 ? hex(VAN) : hex(r.pick(PAINTS)) });
    }
  };
  for (const [i, p] of c.entries()) { side(p, i); yield; }
  for (const d of mine) for (let i = 0; i < d.n; i++) {
    const s = (i - (d.n - 1) / 2) * 0.86, x = d.x + d.dx * s, z = d.z + d.dz * s, ox = d.dz, oz = -d.dx; // out into the road
    b.color('b9bdc0', M.METAL).box(x - ox * 0.75, 0.4, z - oz * 0.75, 0.2, 0.8, 0.3, d.dx, d.dz); b.color('2a62c9', M.PAINT).box(x - ox * 0.75, 0.82, z - oz * 0.75, 0.21, 0.05, 0.31, d.dx, d.dz);
    if ((d.id * 7 + i * 5) % 9 < 6) out.bikes.push({ x: x + ox * 0.05, z: z + oz * 0.05, yaw: Math.atan2(-ox, oz) });
  }
  // Fallen leaves gather under the trees and along the kerb.
  const T = city.trees;
  for (const t of block.trees || []) {
    const x = T[t * 6], z = T[t * 6 + 1], hue = T[t * 6 + 4];
    fine.color('4a3c2c', M.PATH).quad([x - 0.65, KERB + 0.012, z - 0.65], [x - 0.65, KERB + 0.012, z + 0.65], [x + 0.65, KERB + 0.012, z + 0.65], [x + 0.65, KERB + 0.012, z - 0.65], undefined, [0, 1, 0]);
    for (let i = 0; i < 34; i++) {
      const a = r() * TAU, d = r() ** 0.7 * 4.6, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, s = r.range(0.03, 0.065), e = r() * TAU, u = Math.cos(e) * s, v = Math.sin(e) * s;
      let on = false; for (const g of [c]) on = insideFast(g, px, pz); const y = (on ? KERB : 0) + r.range(0.012, 0.035);
      const k = hue * 0.7 + r() * 0.3; fine.color([lerp(0.6, 0.4, k), lerp(0.48, 0.22, k), 0.13], M.LEAFY).quad([px - u, y, pz - v], [px + v * 0.6, y + 0.012, pz - u * 0.6], [px + u * 1.2, y, pz + v * 1.2], [px - v * 0.6, y + 0.006, pz + u * 0.6], undefined, [0, 1, 0]);
    }
    yield;
  }
  // Newspaper boxes near the far corner of an avenue with shops, their backs to the road. Last of all, so that r moves nothing else.
  c.forEach((p, i) => {
    const F = wallFrame(b, p, c[(i + 1) % c.length]), road = city.roads[p.t]; if (!road || road.ring || road.w < 14 || F.len < 18 || !(block.buildings || []).some((B) => B.shop) || r() > 0.25) return;
    for (let k = r.int(2); k >= 0; k--) newsBox(b, bars, F.at(F.len - 3.6 - k * 0.56, -0.95, KERB), r, -F.nx, -F.nz);
  });
  const solid = b.ic; b.append(bars); out.casts = [b.ic, solid, solid]; b.append(fine); out.b = b; return out; // smallest last, so that shadows can leave them out
}
function insideFast(poly, x, z) { let on = true; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; if ((q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x) < 0) { on = false; break; } } return on; }

export class Detail {
  constructor(gl, city, names) {
    this.gl = gl; this.city = city; this.names = names; this.docks = placeDocks(city); this.live = new Map(); this.statics = []; this.lamps = []; this.steam = [];
    this.cars = KINDS.map((k) => [car(k), car(k, true)].map((m) => new Instances(uploadMesh(gl, m, true), 200)));
    this.shades = KINDS.map((k) => new Instances(uploadMesh(gl, car(k, true), true), 200)); // the simple car throws the shadow for both
    const bike = merge([bikeFrame('d6d9dc', 2.6), bikeFront('d6d9dc', 2.6), [bikeWheel(), translate(...BIKE.FRONT_AXLE)], [bikeWheel(), translate(...BIKE.REAR_AXLE)]]);
    this.bikes = new Instances(uploadMesh(gl, bike, true), 64); this.bus = new Instances(uploadMesh(gl, bus(), true), 8);
    this.things = [...this.cars.flat().map((i) => ({ mesh: i.mesh, ghost: true })), ...this.shades.map((i) => ({ mesh: i.mesh, shadow: true })), { mesh: this.bikes.mesh, near: true }, { mesh: this.bus.mesh }];
  }
  /** One car, in full up close and simplified further off. */
  car(kind, x, y, z, yaw, tint, d2) { this.cars[kind][d2 < 1150 ? 0 : 1].place(x, y, z, yaw, 1, 1, ...tint); if (d2 < 12100) this.shades[kind].place(x, y, z, yaw); }
  /** Refill the instance buffers: parked cars and docked bikes here, moving ones by `more`. */
  fill(eye, more) {
    for (const c of [...this.cars.flat(), ...this.shades]) c.clear(); this.bikes.clear(); this.bus.clear();
    for (const d of this.statics) {
      for (const c of d.cars) { const q = (c.x - eye[0]) ** 2 + (c.z - eye[2]) ** 2; if (q < 62500) this.car(c.kind, c.x, 0, c.z, c.yaw, c.tint, q); }
      for (const c of d.bikes) if ((c.x - eye[0]) ** 2 + (c.z - eye[2]) ** 2 < 3600) this.bikes.place(c.x, 0, c.z, c.yaw);
    }
    more?.();
    for (const c of [...this.cars.flat(), ...this.shades]) c.upload(this.gl); this.bikes.upload(this.gl); this.bus.upload(this.gl);
  }
  /** Drop the blocks left behind and go on building the nearest missing one for `ms`. Returns true if the set changed. */
  update(eye, reach, ms = 2.5) {
    if (eye[1] > 90) reach = 0;
    let changed = false;
    for (const [id, d] of this.live) if (away(d.block, eye) > reach + 50) { d.mesh.free(); if (d.query) this.gl.deleteQuery(d.query); this.live.delete(id); changed = true; }
    const want = reach ? [...new Set(this.city.blockGrid.near(eye[0], eye[2], reach))].filter((k) => !this.live.has(k.id)).map((k) => [away(k, eye), k]).filter(([d]) => d < reach).sort((p, q) => (q[1] === this.job?.block) - (p[1] === this.job?.block) || p[0] - q[0]) : []; // finish the one that is begun
    this.waiting = want.length;
    const until = performance.now() + (want.length > 4 ? ms * 2.5 : ms); // after a jump across town there is more to catch up on than a ride ever leaves
    for (const [, block] of want) {
      if (this.job?.block !== block) this.job = { block, steps: buildBlock(this.city, block, this.docks, this.names) };
      let s; do s = this.job.steps.next(); while (!s.done && performance.now() < until);
      if (!s.done) break;
      const d = s.value, k = block.box; this.job = null;
      this.live.set(block.id, { ...d, b: null, block, mesh: Object.assign(uploadMesh(this.gl, d.b), { casts: d.casts }), box: [k.x0 - 6, 0, k.z0 - 6, k.x1 + 6, 60, k.z1 + 6], near: true, tris: d.b.ic / 3 }); changed = true;
      if (performance.now() >= until) break;
    }
    if (changed) { this.statics = [...this.live.values()]; this.lamps = this.statics.flatMap((d) => d.lamps); this.steam = this.statics.flatMap((d) => d.steam); }
    return changed;
  }
}
const away = (b, e) => Math.hypot(Math.max(b.box.x0 - e[0], 0, e[0] - b.box.x1), Math.max(b.box.z0 - e[2], 0, e[2] - b.box.z1));
export function merge(parts) {
  const out = new Builder(20000);
  for (const p of parts) {
    const [b, m] = Array.isArray(p) ? p : [p, null], first = out.vc;
    for (let i = 0; i < b.vc; i++) { const o = i * 7, q = i * 28; out.at(m); out.c = b.u8.subarray(q + 16, q + 20); out.m = b.u8[q + 15]; out.vert(b.f[o], b.f[o + 1], b.f[o + 2], b.i8[q + 12] / 127, b.i8[q + 13] / 127, b.i8[q + 14] / 127, b.f[o + 5], b.f[o + 6]); }
    for (let i = 0; i < b.ic; i += 3) out.tri(first + b.idx[i], first + b.idx[i + 1], first + b.idx[i + 2]);
  }
  return out;
}
export { wallFrame, stoop, fence, shopFront, entrance, lampPost, lightHead, shed, bags, pole, barrel, cone, barrier, diamond, bin, boxes, foodCart, subway, flag, oneWay, parkingMeter, bollard, kerbSign, steamStack, mailbox, hydrant, newsBox }; // for the catalogue in parts.js
