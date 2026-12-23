// The things that move or repeat: trees, cars, people, the bike and its rider.
// Everything faces -z, which is uptown at heading 0.
import { Builder, M, capsule, ellipsoid, sculpt } from './mesh.js';
import { rng, TAU, lerp, clamp, norm3, cross3, sub3, add3, chain, translate, rotY, rotZ } from './math.js';

// ---------------------------------------------------------------- trees

/** A street tree 10 m tall. lod 0 is for the kerb beside you, 2 for the far end of the park. */
export function tree(seed, lod) {
  const b = new Builder(lod ? 2000 : 9000), r = rng(seed * 97 + 5), mid = [0, 6.6, 0];
  const card = (p, size) => {
    const n = norm3(add3(sub3(p, mid), [0, 0.8, 0])), a = r() * TAU, e = r.range(-0.9, 0.9);
    const u = [Math.cos(a), e * 0.4, Math.sin(a)], v = norm3(cross3(u, [Math.sin(a) * e, 1, -Math.cos(a) * e])), w = norm3(cross3(v, u));
    const out = clamp(Math.hypot(p[0], p[1] - mid[1], p[2]) / 3.6);
    b.color([r(), r(), 0.25 + 0.75 * out * clamp(p[1] / 8)], M.LEAFY);
    const q = (i, j) => [p[0] + (v[0] * i + w[0] * j) * size, p[1] + (v[1] * i + w[1] * j) * size, p[2] + (v[2] * i + w[2] * j) * size];
    b.quad(q(-0.5, -0.5), q(0.5, -0.5), q(0.5, 0.5), q(-0.5, 0.5), [0, 0, 1, 0, 1, 1, 0, 1], n);
  };
  const bark = r.pick(['5d5347', '6a6052', '4b4239', '7c7565']);
  if (lod === 2) {
    b.color(bark, M.BARK).tube([[0, 0, 0], [0, 4.5, 0]], [0.16, 0.08], 4, false);
    for (let i = 0; i < 16; i++) { const a = r() * TAU, t = r.range(-1, 1), d = Math.sqrt(1 - t * t) * r.range(0.4, 1); card([Math.cos(a) * d * 2.4, 6.3 + t * 2.7, Math.sin(a) * d * 2.4], 3.1); }
    return b;
  }
  const sides = lod ? 4 : 7, last = lod ? 2 : 3;
  const grow = (p, d, len, rad, depth) => {
    const pts = [p], rr = [rad]; let q = p, dir = d;
    const steps = lod ? 2 : 3;
    for (let i = 1; i <= steps; i++) {
      dir = norm3([dir[0] + r.range(-0.17, 0.17), dir[1] + r.range(-0.03, 0.13), dir[2] + r.range(-0.17, 0.17)]);
      q = add3(q, dir, len / steps); pts.push(q); rr.push(rad * lerp(1, 0.62, i / steps));
    }
    b.color(bark, M.BARK).tube(pts, rr, Math.max(3, sides - depth), false);
    if (depth >= last - 1 && (lod || r() < 0.9)) for (let i = 0, n = lod ? 4 : 5; i < n; i++) { // sprays at the ends of twigs, with gaps between
      const k = (lod ? r.range(0.2, 1) : r.range(0.55, 1)) * (pts.length - 1), a = pts[Math.floor(k)], c = pts[Math.min(pts.length - 1, Math.floor(k) + 1)];
      const s = lod ? 0.6 : 0.3;
      card([lerp(a[0], c[0], k % 1) + r.range(-s, s), lerp(a[1], c[1], k % 1) + r.range(-s, s), lerp(a[2], c[2], k % 1) + r.range(-s, s)], lod ? r.range(1.3, 1.9) : r.range(0.72, 1.12));
    }
    if (depth === last) return;
    const n = depth === 0 ? 5 : depth === 1 ? 4 : 3, turn = r() * TAU;
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * TAU + r.range(-0.4, 0.4), spread = r.range(0.45, 0.95), up = norm3(cross3(dir, [0.3, 0.1, 1])), side = norm3(cross3(dir, up));
      const c = norm3([0, 1, 2].map((k) => dir[k] + (up[k] * Math.cos(a) + side[k] * Math.sin(a)) * spread));
      grow(i % 2 ? q : pts[pts.length - 2], c, len * r.range(0.62, 0.82), rr[rr.length - 1] * 0.72, depth + 1);
    }
  };
  grow([0, 0, 0], [r.range(-0.05, 0.05), 1, r.range(-0.05, 0.05)], 3.4, 0.165, 0);
  return b;
}

// ---------------------------------------------------------------- vehicles

/** Skin a grid of points. mats(i, j) gives [colour, material]; edges sharper than the crease stay sharp. */
function skin(b, rows, mats, crease = 0.72) {
  const n = rows.length, m = rows[0].length, face = [];
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) {
    const a = rows[i][j], c = rows[i + 1][j + 1], d1 = sub3(c, a), d2 = sub3(rows[i][j + 1], rows[i + 1][j]);
    face.push(norm3(cross3(d1, d2)));
  }
  const at = (i, j) => (i < 0 || j < 0 || i >= n - 1 || j >= m - 1 ? null : face[i * (m - 1) + j]);
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) {
    const f = at(i, j), pts = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    if (Math.hypot(...f) < 0.5) continue;
    const mat = mats(i, j); b.color(mat[0], mat[1]);
    const v = pts.map(([p, q]) => {
      const s = [0, 0, 0];
      for (const g of [at(p, q), at(p - 1, q), at(p, q - 1), at(p - 1, q - 1)]) if (g && g[0] * f[0] + g[1] * f[1] + g[2] * f[2] > crease) { s[0] += g[0]; s[1] += g[1]; s[2] += g[2]; }
      return b.vert(...rows[p][q], ...norm3(s), mat[2], mat[3] ?? (mat[2] === undefined ? undefined : q - j));
    });
    b.tri(v[0], v[1], v[2]); b.tri(v[0], v[2], v[3]);
  }
}

function wheel(b, x, y, z, r, w, side) {
  const had = b.xf, m = chain(translate(x, y, z), rotZ(side > 0 ? -Math.PI / 2 : Math.PI / 2));
  b.at(m);
  b.color('454543', M.RUBBER).lathe(0, 0, 0, [[r * 0.62, -w * 0.4], [r * 0.95, -w / 2], [r, -w * 0.3], [r, w * 0.3], [r * 0.95, w / 2], [r * 0.66, w / 2], [r * 0.64, w * 0.42]], 18);
  b.color('0a0a0b', M.MATTE).lathe(0, 0, 0, [[r * 0.64, w * 0.42], [r * 0.6, w * 0.1], [0, w * 0.1]], 14); // spokes are painted on a disc in front of the dark
  const k = r * 0.68, y0 = w * 0.44; b.color('b9bbbc', M.RIM).quad([-k, y0, k], [k, y0, k], [k, y0, -k], [-k, y0, -k], [-1, 1, 1, 1, 1, -1, -1, -1], [0, 1, 0]);
  b.at(had);
}

const CARS = {
  sedan: { L: 4.75, W: 1.86, H: 1.44, belt: 0.93, hood: 0.86, screen: [-0.92, -0.18], back: [1.12, 1.92], deck: 0.98 },
  suv: { L: 4.7, W: 1.92, H: 1.74, belt: 1.06, hood: 1.02, screen: [-1.0, -0.38], back: [1.95, 2.24], deck: 1.02 },
  van: { L: 6.0, W: 2.08, H: 2.6, belt: 1.25, hood: 1.18, screen: [-2.2, -1.5], back: [2.93, 2.96], deck: 1.2, panel: true },
  pickup: { L: 5.6, W: 1.98, H: 1.82, belt: 1.12, hood: 1.1, screen: [-1.05, -0.45], back: [0.72, 0.95], deck: 1.14, bed: true },
};
/** A car: rings of points from nose to tail. far: fewer rings, and nothing that cannot be made out from sixty metres. */
export function car(kind, far = false) {
  const k = CARS[kind === 'taxi' ? 'sedan' : kind], b = new Builder(far ? 700 : 5000), hl = k.L / 2, hw = k.W / 2, yb = 0.2, wheelZ = [-hl + 0.92, hl - 0.98], [s0, s1] = k.screen, [r0, r1] = k.back;
  const wr = { suv: 0.365, pickup: 0.38, van: 0.395 }[kind] ?? 0.335, doors = [lerp(s1, r0, 0.4), s0 + 0.42], round = [-wheelZ[0] / 4, wheelZ[1] / 4, wr]; // the shader cuts the wheel arches and paints doors, lamps and bumpers from these; it tells the kinds apart by the wheel's radius
  const paint = [far ? [0, 0, 0] : round, M.TINT, ...(k.panel ? [doors[1], doors[1]] : doors)], glass = ['0a0c0e', M.GLASS, 1], trim = ['141516', M.RUBBER], white = ['ffffff', M.HEAD, 0], red = ['ffffff', M.TAIL, 0];
  const nose = k.hood - 0.1, bend = k.panel ? 0.22 : 0.5;
  const top = (z) => {
    if (z < s0) { const t = clamp((z + hl) / (s0 + hl)); const e = Math.min(1, (z + hl) / 0.14); return lerp(nose - 0.1 + 0.1 * Math.sqrt(1 - (1 - e) ** 2), k.hood + 0.08, t ** 0.85); }
    if (z < s1) return lerp(k.hood + 0.08, k.H - 0.04, Math.sin(((z - s0) / (s1 - s0)) * 1.45) / Math.sin(1.45));
    if (z < r0) { const t = (z - s1) / (r0 - s1); return k.H - 0.04 + 0.04 * Math.sin(Math.min(1, t * 1.7) * Math.PI / 2) - (k.panel ? 0 : 0.07 * t * t); }
    if (z < r1) return lerp(k.H - (k.panel ? 0 : 0.07), k.deck, ((z - r0) / (r1 - r0)) ** 1.15);
    return lerp(k.deck, k.deck - 0.05, (z - r1) / Math.max(hl - r1, 0.01));
  };
  const cut = far ? [0.14, 0.5] : [0.03, 0.08, 0.16, 0.28, 0.42, 0.6], side = far ? [0.4] : [0.12, 0.38, 0.42, 0.7, 0.9];
  const zs = [-hl, ...cut.map((c) => -hl + c), ...(far ? [] : [lerp(-hl + 0.6, s0, 0.5), lerp(s0, s1, 0.33), lerp(s0, s1, 0.66), lerp(r0, r1, 0.5)]), ...(far ? [] : wheelZ.flatMap((z) => [-0.52, -0.3, 0, 0.3, 0.52].map((o) => z + o)).filter((z) => Math.abs(z) < hl - 0.62 && Math.min(...[s0, s1, r0, r1].map((q) => Math.abs(q - z))) > 0.05)), s0, s1, ...side.map((t) => lerp(s1, r0, t)), r0, r1, ...cut.map((c) => hl - c).filter((z) => z > r1 + 0.02), hl].sort((x, y) => x - y);
  const rows = zs.map((z) => {
    const d = hl - Math.abs(z), curl = 1 - Math.min(1, d / bend), w = hw * (1 - 0.03 * (z / hl) ** 2) * (1 - (k.panel ? 0.12 : 0.3) * (1 - Math.sqrt(1 - curl * curl))), t = top(z), low = yb + (far ? 0.13 : 0.03) * curl ** 3;
    const belt = Math.min(k.belt, t - 0.03), cabin = t > k.belt + 0.06, up = clamp((t - k.belt) / (k.H - k.belt)), roof = cabin ? w * lerp(0.93, k.panel ? 0.93 : 0.75, up) : w * 0.88;
    const arch = far ? 0 : 0.035 * Math.max(0, ...wheelZ.map((q) => 1 - ((z - q) / 0.6) ** 2)); // wings swell over the wheels, doors are hollow between
    const half = [[0, low + 0.12], [w * 0.88, low + 0.02], [w * 0.985 + arch, low + 0.1], [w * 0.968 + arch, lerp(low, belt, 0.45)], [w + arch * 0.6, belt - 0.19], [w * 0.985, belt - 0.05], [w * 0.95, belt], [w * 0.93, cabin ? belt + 0.02 : lerp(belt, t, 0.5)],
      [roof, cabin ? t - 0.075 : t - 0.014], [roof - 0.09, t - 0.018], [roof * 0.5, t + (cabin ? 0.004 : 0.012)], [0, t + (cabin ? 0.012 : 0.02)]].map(([x, y]) => [x, Math.max(y, low)]);
    return [...half.map(([x, y]) => [x, y, z]), ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y, z])];
  });
  const m = rows[0].length, midRow = (m - 1) / 2, pillarAt = lerp(s1, r0, 0.4);
  skin(b, rows, (i, j) => {
    const q = j < midRow ? j : m - 2 - j, z = (zs[i] + zs[i + 1]) / 2, cab = top(z) > k.belt + 0.1, inCab = z > s0 && z < r1;
    if (q <= (far ? 1 : 0)) return trim;
    if (far && q === 4 && !k.panel) { if (z < -hl + 0.42) return white; if (z > hl - 0.3) return red; }
    if (inCab && cab && q === 7) { const pillar = !far && Math.abs(z - pillarAt) < (r0 - s1) * 0.03; return pillar || (k.panel && z > -1.2) ? (k.panel ? paint : trim) : glass; }
    if (q >= 8 && ((z > s0 && z < s1) || (!k.panel && z > r0 && z < r1))) return q === 8 ? paint : ['0a0c0e', M.GLASS, q > 9 ? 0 : j < midRow ? 2 : 3];
    return paint;
  });
  for (const s of [-1, 1]) {
    const cap = s < 0 ? rows[0] : rows[rows.length - 1]; b.color(...paint); const c = b.vert(0, 0.5, s * hl, 0, 0, s), ids = cap.map((p) => b.vert(...p, 0, 0, s));
    for (let j = 0; j < m; j++) b.tri(c, ids[s < 0 ? j : (j + 1) % m], ids[s < 0 ? (j + 1) % m : j]);
  }
  const lamp = ([c, mat, day, night], ...box) => { b.color(c, mat); const n = b.vc; b.box(...box); for (let i = n; i < b.vc; i++) { b.f[i * 7 + 5] = day; b.f[i * 7 + 6] = night; } };
  const y1 = Math.min(k.belt, top(-hl) - 0.03) - 0.12, y2 = Math.min(k.belt, top(hl) - 0.03) - 0.12, end = hw * (k.panel ? 0.86 : 0.7);
  const face = (s, x, y, w, h, out, color, mat, u = 0) => { const z = s * (hl + out), e = s * w / 2; b.color(color, mat).quad([x + e, y - h / 2, z], [x - e, y - h / 2, z], [x - e, y + h / 2, z], [x + e, y + h / 2, z], [u, 0, u + 1, 0, u + 1, 1, u, 1], [0, 0, s]); };
  if (far) for (const s of [-1, 1]) { face(-1, s * (end - 0.15), k.panel ? 0.9 : y1, 0.32, k.panel ? 0.2 : 0.14, 0.006, ...white); face(1, s * (end - 0.13), k.panel ? 1.05 : y2, k.panel ? 0.16 : 0.3, kind === 'suv' ? 0.2 : k.panel ? 0.42 : 0.14, 0.006, ...red); }
  face(-1, 0, y1 - (k.panel ? 0.04 : 0.07), end * 1.28, k.panel ? 0.3 : 0.25, 0.008, 'ffffff', M.GRILLE); face(-1, 0, 0.35, end * 1.5, 0.15, 0.008, '000000', M.GRILLE);
  if (!far) { face(1, 0, y2 - (kind === 'suv' || k.panel ? 0.16 : 0.02), 0.32, 0.16, 0.008, 'ffffff', M.GRILLE, 2); face(-1, 0, 0.42, 0.32, 0.16, 0.012, 'ffffff', M.GRILLE, 2); }
  b.color('000000', M.SHADE).quad([-hw - 0.35, 0.018, hl + 0.35], [hw + 0.35, 0.018, hl + 0.35], [hw + 0.35, 0.018, -hl - 0.35], [-hw - 0.35, 0.018, -hl - 0.35], [-1, 1, 1, 1, 1, -1, -1, -1], [0, 1, 0]);
  if (far) { for (const s of [-1, 1]) for (const z of wheelZ) b.at(chain(translate(s * (hw - 0.09), 0.33, z), rotZ(-s * Math.PI / 2))).color('0c0c0d', M.RUBBER).lathe(0, 0, 0, [[0, 0.11], [0.33, 0.11], [0.33, -0.1]], 8).at(null); }
  else {
    for (const s of [-1, 1]) for (const z of wheelZ) {
      b.at(chain(translate(s * (hw - 0.115), wr, z), rotZ(-s * Math.PI / 2))).color('060607', M.MATTE).lathe(0, 0, 0, [[0, -0.12], [wr + 0.03, -0.12], [wr + 0.05, 0.02]], 16).at(null);
      wheel(b, s * (hw - 0.09), wr, z, wr, 0.215, s);
    }
    for (const s of [-1, 1]) {
      b.color([0, 0, 0], M.TINT).sphere(s * (hw + 0.09), k.belt + 0.1, s0 + 0.5, 0.095, 0.065, 10).color(...trim).box(s * (hw + 0.02), k.belt + 0.06, s0 + 0.5, 0.12, 0.03, 0.06);
      for (const z of [0.02, 0.95]) if (!k.panel) b.color('b8bbbd', M.METAL).box(s * (hw * 0.995), k.belt - 0.12, s1 + z + 0.25, 0.03, 0.025, 0.16);
    }
  }
  if (k.bed) b.color('111213', M.RUBBER).box(0, k.deck + 0.01, (r1 + hl) / 2 + 0.05, k.W * 0.76, 0.05, hl - r1 - 0.3);
  if (kind === 'taxi') {
    lamp(['ffd45a', M.GLOW, 0.5, 2], 0, k.H + 0.09, 0.25, 0.62, 0.17, 0.2);
    if (!far) { b.color('141414', M.RUBBER); for (const s of [-1, 1]) for (let i = 0; i < 9; i++) b.box(s * hw * 0.998, 0.6 + (i % 2) * 0.07, -0.55 + i * 0.13, 0.012, 0.07, 0.13); }
  }
  return b;
}
export function bus() {
  const b = new Builder(3000), L = 11.6, W = 2.55, H = 3.05;
  b.color('b9bab6', M.PAINT).box(0, 0.35 + (H - 0.35) / 2, 0, W, H - 0.35, L); b.color('000000', M.SHADE).quad([-1.75, 0.018, 6.3], [1.75, 0.018, 6.3], [1.75, 0.018, -6.3], [-1.75, 0.018, -6.3], [-1, 1, 1, 1, 1, -1, -1, -1], [0, 1, 0]);
  b.color('27486f', M.PAINT).box(0, 0.75, 0, W + 0.02, 0.5, L + 0.02); b.color('b08f2a', M.PAINT).box(0, 1.06, 0, W + 0.024, 0.07, L + 0.024);
  b.color('0a0c0e', M.GLASS).box(0, 1.92, 0.2, W + 0.03, 0.95, L - 1.1).box(0, 1.85, -L / 2 - 0.005, W - 0.25, 1.35, 0.05).box(0, 2.1, L / 2 + 0.005, W - 0.5, 0.8, 0.05);
  b.color('dfe3e6', M.PAINT); for (let z = -4; z < 5; z += 1.5) b.box(0, 1.92, z, W + 0.04, 0.95, 0.09);
  const glow = (c, d, n, f) => { b.color(c, M.GLOW); const i0 = b.vc; f(); for (let i = i0; i < b.vc; i++) { b.f[i * 7 + 5] = d; b.f[i * 7 + 6] = n; } };
  glow('ff9d2e', 2.5, 2.5, () => b.box(0, 2.78, -L / 2 - 0.02, 1.5, 0.2, 0.03));
  for (const s of [-1, 1]) {
    glow('fff4dc', 0.35, 5, () => b.box(s * 0.98, 0.72, -L / 2 - 0.02, 0.36, 0.2, 0.05)); glow('d01410', 0.3, 2.5, () => b.box(s * 1.08, 1.05, L / 2 + 0.01, 0.2, 0.36, 0.05));
    for (const z of [-L / 2 + 2.6, L / 2 - 3]) { b.color('060607', M.MATTE).at(chain(translate(s * (W / 2 - 0.1), 0.48, z), rotZ(-s * Math.PI / 2))).lathe(0, 0, 0, [[0, 0.115], [0.57, 0.115], [0.57, 0]], 18).at(null); wheel(b, s * (W / 2 - 0.08), 0.48, z, 0.48, 0.24, s); }
  }
  return b;
}

// ---------------------------------------------------------------- people

const white = 'ffffff';
export function person(kind, step = 0.022) {
  const b = new Builder(3000), near = step < 0.04, P = [], fine = [], arms = [], part = (mat, d, k = 0.03, bone = 0, pivot = 0, pri = 0, to = P) => to.push({ d, k, mat, color: dress(), uv: [bone, pivot], pri });
  const skirt = kind === 2, w = skirt ? 0.92 : 1, hem = [0.86, 0.93, 0.66][kind], dress = () => [hem / 2, 1, 1]; // the height of the hem travels in the colour
  for (const s of [-1, 1]) { // the weight rests on one leg
    const leg = s < 0 ? 1 : 2, arm = s < 0 ? 3 : 4, x = s * 0.09;
    part(M.P_LEGS, (p) => capsule(p, [x, 0.9, 0], [x * 1.05, 0.5, -0.01], 0.094 * w, 0.07 * w), 0.02, leg, 0.9);
    part(M.P_LEGS, (p) => capsule(p, [x * 1.05, 0.5, -0.01], [x * 1.05, 0.1, 0.02], 0.07 * w, 0.064 * w), 0.02, leg, 0.9);
    part(M.P_SHOES, (p) => capsule(p, [x * 1.08, 0.05, 0.05], [x * 1.25, 0.04, -0.13], 0.048, 0.04), 0.01, leg, 0.9);
    part(M.P_TOP, (p) => capsule(p, [s * 0.186 * w, 1.385, 0], [s * 0.24 * w, 1.13, 0.015], 0.07, 0.052), 0.05, arm, 1.4, 0, arms); // arms are a surface of their own, or a raised one would drag the coat along
    part(M.P_TOP, (p) => capsule(p, [s * 0.24 * w, 1.13, 0.015], [s * 0.235, 0.885, -0.02], 0.049, 0.036), 0.03, arm, 1.4, 0, arms);
    if (!near) { part(M.P_SKIN, (p) => capsule(p, [s * 0.235, 0.86, -0.025], [s * 0.23, 0.78, -0.035], 0.036, 0.03), 0.01, arm, 1.4, 0, arms); continue; }
    const hand = [], piece = (d, k) => part(M.P_SKIN, d, k, arm, 1.4, 0, hand); // palm, two pairs of fingers, thumb
    piece((p) => capsule(p, [s * 0.235, 0.92, -0.02], [s * 0.234, 0.86, -0.025], 0.029, 0.024), 0); piece((p) => ellipsoid(p, [s * 0.233, 0.832, -0.03], [0.018, 0.046, 0.037]), 0.02);
    piece((p) => capsule(p, [s * 0.231, 0.805, -0.047], [s * 0.216, 0.738, -0.056], 0.0165, 0.012), 0.012); piece((p) => capsule(p, [s * 0.231, 0.8, -0.016], [s * 0.214, 0.742, -0.026], 0.0165, 0.012), 0.012);
    piece((p) => capsule(p, [s * 0.227, 0.85, -0.056], [s * 0.21, 0.795, -0.082], 0.0145, 0.0105), 0.012);
    sculpt(b, hand, [s * 0.235 - 0.055, 0.7, -0.12], [s * 0.235 + 0.055, 0.915, 0.03], 0.0125);
    if (s < 0) { const n = b.vc; b.color(dress(), M.P_BAG).box(-0.206, 0.775, -0.03, 0.01, 0.145, 0.072); for (let i = n; i < b.vc; i++) { b.f[i * 7 + 5] = 5; b.f[i * 7 + 6] = 1.4; } }
  }
  part(M.P_TOP, (p) => { const d = capsule([p[0] * 0.66, p[1], p[2] * 1.06], [0, 1.0, 0], [0, 1.35, 0], 0.108, 0.114); return near ? d + 0.006 * Math.sin(p[1] * 36 + p[0] * 19 + p[2] * 11) : d; }, 0.06); // cloth, not a tube
  part(M.P_TOP, (p) => capsule([Math.abs(p[0]), p[1], p[2]], [0, 1.465, 0.005], [0.175, 1.4, 0.005], 0.056, 0.07), 0.05);
  if (hem < 0.9) part(M.P_TOP, (p) => Math.max(capsule([p[0] * 0.8, p[1], p[2]], [0, 1.1, 0], [0, hem - 0.1, 0], 0.115, 0.15), hem + 0.012 - p[1]), 0.012, 0, 0, 0.04);
  else part(M.P_LEGS, (p) => capsule([p[0] * 0.75, p[1], p[2]], [0, 0.97, 0], [0, 0.94, 0], 0.11, 0.095), 0.03);
  part(M.P_SKIN, (p) => capsule(p, [0, 1.44, 0], [0, 1.55, -0.01], 0.05), 0.02);
  const head = near ? fine : P, skull = (d, k, mat = M.P_SKIN) => part(mat, d, k, 0, 0, 0, head);
  skull((p) => ellipsoid(p, [0, 1.652, 0.002], [0.077, 0.095, 0.095]), 0.02); skull((p) => ellipsoid(p, [0, 1.585, -0.036], [0.056, 0.066, 0.06]), 0.04);
  if (near) { skull((p) => capsule(p, [0, 1.45, 0.004], [0, 1.57, 0.0], 0.05, 0.047), 0.025); skull((p) => capsule(p, [-0.012, 1.538, -0.076], [0.012, 1.538, -0.076], 0.017), 0.03); skull((p) => capsule([Math.abs(p[0]), p[1], p[2]], [0.008, 1.664, -0.086], [0.05, 1.66, -0.07], 0.011), 0.022);
    skull((p) => capsule(p, [0, 1.648, -0.092], [0, 1.609, -0.112], 0.0075, 0.0125), 0.014); skull((p) => ellipsoid([Math.abs(p[0]), p[1], p[2]], [0.078, 1.625, 0.008], [0.012, 0.03, 0.019]), 0.008); }
  skull((p) => ellipsoid(p, [0, 1.664, 0.016], [0.083, 0.098, 0.096]) + (near ? 0.0045 * Math.sin(p[0] * 95 + p[1] * 40) * Math.sin(p[2] * 80 - p[1] * 55) : 0), 0.012, M.P_HAIR);
  if (skirt) skull((p) => capsule([p[0] * 0.8, p[1], p[2]], [0, 1.63, 0.05], [0, 1.45, 0.062], 0.07, 0.034) + (near ? 0.006 * Math.sin(p[0] * 110 + p[1] * 12) : 0), 0.03, M.P_HAIR);
  if (kind === 1) { part(M.P_BAG, (p) => ellipsoid(p, [0, 1.2, 0.175], [0.15, 0.22, 0.1]), 0); skull((p) => ellipsoid(p, [0, 1.705, -0.01], [0.084, 0.062, 0.1]), 0.015, M.P_HAIR); }
  if (skirt) part(M.P_BAG, (p) => ellipsoid(p, [0.2, 0.97, 0.09], [0.05, 0.1, 0.12]), 0);
  sculpt(b, P, [-0.42, -0.02, -0.26], [0.42, 1.8, 0.32], step); sculpt(b, arms, [-0.34, 0.7, -0.14], [0.34, 1.5, 0.12], step); if (near) sculpt(b, fine, [-0.13, 1.4, -0.15], [0.13, 1.79, 0.15], 0.0125);
  b.color('000000', M.SHADE).quad([-0.42, 0.012, 0.42], [0.42, 0.012, 0.42], [0.42, 0.012, -0.42], [-0.42, 0.012, -0.42], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 0]); return b;
}

// ---------------------------------------------------------------- the bike

const FRONT_AXLE = [0, 0.345, -0.6], REAR_AXLE = [0, 0.345, 0.52], HEAD_TOP = [0, 0.98, -0.4], HEAD_LOW = [0, 0.72, -0.485];
export const BIKE = { FRONT_AXLE, REAR_AXLE, HEAD_TOP, CRANK: [0, 0.3, 0.02], WHEEL: 0.345 };

export function bikeWheel() {
  const b = new Builder(1500), r = BIKE.WHEEL;
  const ring = (rad, t, n = 40) => { const p = []; for (let i = 0; i <= n; i++) { const a = (i / n) * TAU; p.push([0, Math.cos(a) * rad, Math.sin(a) * rad]); } b.tube(p, t, 8, false); };
  b.color('131416', M.RUBBER); ring(r - 0.024, 0.024);
  b.color('2c2e31', M.PAINT); ring(r - 0.056, 0.013);
  b.color('3a3d40', M.METAL).tube([[-0.05, 0, 0], [0.05, 0, 0]], 0.05, 14);
  b.color('9b9fa3', M.METAL);
  for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU, s = i % 2 ? 1 : -1, k = a + (i % 4 < 2 ? 0.35 : -0.35); b.tube([[s * 0.04, Math.cos(k) * 0.045, Math.sin(k) * 0.045], [0, Math.cos(a) * (r - 0.06), Math.sin(a) * (r - 0.06)]], 0.0016, 3, false); }
  return b;
}

export function bikeFrame(tint = 'ffffff', coarse = 1) {
  const b = new Builder(6000), S = [tint, M.TINT], dark = ['1b1d20', M.RUBBER];
  // One broad beam sweeps from the head down to the cranks and back to the saddle.
  sculpt(b.color(...S), [
    { d: (p) => capsule([p[0] * 0.9, p[1], p[2]], [0, 0.8, -0.445], [0, 0.42, -0.1], 0.047, 0.055), k: 0.05, mat: S[1], color: S[0] },
    { d: (p) => capsule([p[0] * 0.9, p[1], p[2]], [0, 0.42, -0.1], [0, 0.31, 0.08], 0.055, 0.062), k: 0.06, mat: S[1], color: S[0] },
    { d: (p) => capsule(p, [0, 0.31, 0.06], [0, 0.7, 0.215], 0.04, 0.032), k: 0.05, mat: S[1], color: S[0] },
    { d: (p) => capsule(p, [0, 0.95, -0.41], [0, 0.72, -0.48], 0.036, 0.038), k: 0.03, mat: S[1], color: S[0] },
  ], [-0.1, 0.2, -0.56], [0.1, 1.02, 0.3], 0.012 * coarse);
  for (const s of [-1, 1]) {
    b.color(...S).tube([[s * 0.04, 0.31, 0.08], [s * 0.075, 0.33, 0.3], [s * 0.075, 0.345, 0.52]], 0.016, 8);
    b.tube([[s * 0.03, 0.62, 0.18], [s * 0.075, 0.5, 0.36], [s * 0.075, 0.355, 0.52]], 0.012, 8);
  }
  const fender = (axle, r, from, to, w, c) => { const rows = []; for (let i = 0; i <= 18; i++) { const a = lerp(from, to, i / 18), row = []; for (let j = 0; j <= 6; j++) { const u = j / 6 * 2 - 1, d = r - 0.035 * u * u; row.push([u * w, axle[1] + Math.cos(a) * d, axle[2] + Math.sin(a) * d]); } rows.push(row); } skin(b, rows, () => c, 0.3); };
  fender(REAR_AXLE, 0.395, -0.75, 1.75, 0.06, S);
  for (const s of [-1, 1]) { const rows = []; for (let i = 0; i <= 12; i++) { const a = lerp(-0.7, 1.7, i / 12); rows.push([0.39, 0.33, 0.25].map((r, j) => [s * (0.062 + j * 0.006), REAR_AXLE[1] + Math.cos(a) * r, REAR_AXLE[2] + Math.sin(a) * r])); } skin(b, rows, (i, j) => (j ? dark : S), 0.3); }
  b.color('2a62c9', M.PAINT); for (const s of [-1, 1]) b.box(s * 0.0745, 0.655, 0.6, 0.004, 0.022, 0.2);
  b.color('c71a12', M.GLOW); const n = b.vc; b.box(0, 0.6, 0.905, 0.08, 0.055, 0.03); for (let i = n; i < b.vc; i++) { b.f[i * 7 + 5] = 0.8; b.f[i * 7 + 6] = 4; }
  b.color('a9adb1', M.METAL).tube([[0, 0.68, 0.208], [0, 0.94, 0.3]], 0.0145, 10);
  sculpt(b, [{ d: (p) => capsule([p[0] * 0.62, p[1] * 1.6, p[2]], [0, 0.965 * 1.6, 0.38], [0, 0.96 * 1.6, 0.31], 0.062, 0.05), k: 0.03, mat: dark[1], color: dark[0] }, { d: (p) => capsule(p, [0, 0.962, 0.3], [0, 0.955, 0.16], 0.036, 0.018), k: 0.05, mat: dark[1], color: dark[0] }], [-0.13, 0.88, 0.1], [0.13, 1.03, 0.48], 0.011 * coarse);
  b.color(...dark).at(chain(translate(0.055, 0.3, 0.02), rotZ(-Math.PI / 2))).cylinder(0, 0, 0, 0.1, 0.02, 24).at(null);
  b.box(0.07, 0.33, 0.3, 0.014, 0.05, 0.5);
  return b;
}

/** Fork, bars, display, bell and basket: all that turns with the front wheel. */
export function bikeFront(tint = 'ffffff', coarse = 1) {
  const b = new Builder(9000), S = [tint, M.TINT], D = ['222428', M.RUBBER], steel = ['a4a8ac', M.METAL];
  for (const s of [-1, 1]) b.color(...S).tube([[s * 0.03, 0.72, -0.485], [s * 0.066, 0.66, -0.5], [s * 0.068, 0.345, -0.6]], [0.022, 0.02, 0.014], 10);
  const rows = []; for (let i = 0; i <= 18; i++) { const a = lerp(-1.5, 0.75, i / 18), row = []; for (let j = 0; j <= 6; j++) { const u = j / 6 * 2 - 1, d = 0.392 - 0.03 * u * u; row.push([u * 0.05, 0.345 + Math.cos(a) * d, -0.6 + Math.sin(a) * d]); } rows.push(row); } skin(b, rows, () => S, 0.3);
  b.color(...D).tube([[0, 0.95, -0.408], [0, 1.035, -0.385]], [0.034, 0.03], 14);
  const bar = [[-0.36, 1.045, -0.235], [-0.27, 1.05, -0.262], [-0.19, 1.055, -0.31], [-0.11, 1.058, -0.352], [0, 1.058, -0.365], [0.11, 1.058, -0.352], [0.19, 1.055, -0.31], [0.27, 1.05, -0.262], [0.36, 1.045, -0.235]];
  b.color(...steel).tube(bar, 0.0125, 14);
  sculpt(b, [
    { d: (p) => { const q = [Math.abs(p[0]) - 0.066, Math.abs((p[1] - 1.082) + (p[2] + 0.36) * 0.42) - 0.02, Math.abs(p[2] + 0.362) - 0.048]; return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(...q), 0) - 0.016; }, k: 0.02, mat: D[1], color: D[0] },
    { d: (p) => capsule(p, [-0.145, 1.058, -0.342], [0.145, 1.058, -0.342], 0.0205), k: 0.035, mat: D[1], color: D[0] },
    { d: (p) => capsule(p, [0, 1.06, -0.36], [0, 0.98, -0.4], 0.04, 0.036), k: 0.03, mat: D[1], color: D[0] },
  ], [-0.18, 0.95, -0.46], [0.18, 1.15, -0.27], 0.0072 * coarse);
  const scr = (x, z) => [x, 1.1195 - (z + 0.36) * 0.42, z]; // the display lies in the tilted top
  b.color('050607', M.RUBBER).quad(scr(-0.066, -0.312), scr(0.066, -0.312), scr(0.066, -0.41), scr(-0.066, -0.41));
  const up = (p) => [p[0], p[1] + 0.0012, p[2]];
  b.color(white, M.GAUGE).quad(up(scr(-0.06, -0.317)), up(scr(0.06, -0.317)), up(scr(0.06, -0.404)), up(scr(-0.06, -0.404)));
  for (const s of [-1, 1]) {
    const along = (t) => [s * lerp(0.2, 0.375, t), lerp(1.055, 1.0445, t), lerp(-0.304, -0.231, t)];
    b.color('151618', M.RUBBER).tube([along(0.24), along(0.27), along(0.6), along(0.96), along(1)], [0.014, 0.0185, 0.0175, 0.0195, 0.012], 14);
    b.color(...D).tube([along(-0.18), along(0.0)], 0.0205, 12).tube([along(0.05), along(0.2)], 0.019, 12);
    b.color('54585c', M.METAL).tube([[s * 0.17, 1.05, -0.335], [s * 0.2, 1.045, -0.37], [s * 0.28, 1.035, -0.345], [s * 0.345, 1.03, -0.305]], [0.009, 0.008, 0.0065, 0.007], 8);
    b.color('0f1012', M.RUBBER).tube([[s * 0.17, 1.045, -0.345], [s * 0.12, 1.05, -0.45], [s * 0.05, 1.0, -0.5], [s * 0.02, 0.9, -0.47]], 0.0032, 6);
  }
  b.color('c8963c', M.METAL).lathe(-0.128, 1.076, -0.334, [[0.001, 0.03], [0.012, 0.0285], [0.021, 0.021], [0.0265, 0.008], [0.0265, 0]].reverse(), 22);
  b.color('8a6a2a', M.METAL).cylinder(-0.128, 1.104, -0.334, 0.004, 0.006, 8);
  // Basket: four slatted walls and a floor.
  const T = 1.0, B = 0.775, tw = 0.215, bw = 0.165, z0 = -0.47, z1 = -0.82, bz0 = -0.5, bz1 = -0.77;
  b.color('565a5d', M.PAINT);
  const corner = (x, top, front) => [x * (top ? tw : bw), top ? T + (front ? 0.02 : 0) : B, front ? (top ? z1 : bz1) : (top ? z0 : bz0)];
  const plate = (a, c, d, e) => { b.quad(a, c, d, e); };
  plate(corner(-1, 0, 0), corner(1, 0, 0), corner(1, 1, 0), corner(-1, 1, 0)); plate(corner(-1, 0, 1), corner(1, 0, 1), corner(1, 1, 1), corner(-1, 1, 1));
  for (const s of [-1, 1]) plate(corner(s, 0, 0), corner(s, 0, 1), corner(s, 1, 1), corner(s, 1, 0));
  plate(corner(-1, 0, 0), corner(1, 0, 0), corner(1, 0, 1), corner(-1, 0, 1));
  const rim = [corner(-1, 1, 0), corner(1, 1, 0), corner(1, 1, 1), corner(-1, 1, 1), corner(-1, 1, 0)];
  for (let i = 0; i < 4; i++) b.color('5a5e63', M.RUBBER).tube([rim[i], rim[i + 1]], 0.011, 8);
  for (let i = 0; i < 4; i++) { const t = (i + 0.7) / 4.4, y = lerp(B, T, t), w = lerp(bw, tw, t) + 0.003; b.color('5a5e63', M.RUBBER).box(0, y, lerp(bz0, z0, t) + 0.004, w * 2, 0.006, 0.006); }
  if (coarse === 1) { // what the rider carries: a canvas bag with its flap and strap, and a bottle
    const box = (p, c, h, r) => { const q = p.map((v, i) => Math.abs(v - c[i]) - h[i] + r); return Math.hypot(...q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0) - r; }, sag = (p) => 0.012 * Math.sin(p[0] * 31 + p[2] * 9) * Math.sin(p[2] * 24 + 1);
    sculpt(b, [{ d: (p) => box(p, [0.035, 0.885, -0.655], [0.125, 0.1, 0.085], 0.03) + sag(p), k: 0, mat: M.MATTE, color: '454232' },
      { d: (p) => box(p, [0.035, 0.955, -0.668], [0.13, 0.04, 0.082], 0.02) + sag(p) * 0.8, k: 0.004, mat: M.MATTE, color: '504b38' }], [-0.12, 0.76, -0.77], [0.19, 1.03, -0.54], 0.015);
    b.color('3a2a1c', M.MATTE); for (const x of [-0.03, 0.1]) b.tube([[x, 1.008, -0.76], [x, 1.012, -0.66], [x, 0.97, -0.575]], 0.007, 4);
    b.color('8f979c', M.METAL).tube([[-0.135, 0.8, -0.63], [-0.14, 1.0, -0.64]], 0.032, 14).color('17181a', M.RUBBER).tube([[-0.14, 1.0, -0.64], [-0.141, 1.035, -0.642]], 0.022, 12);
  }
  b.color('fff6e4', M.GLOW); const n = b.vc; b.box(0, 0.84, -0.81, 0.09, 0.05, 0.02); for (let i = n; i < b.vc; i++) { b.f[i * 7 + 5] = 1.2; b.f[i * 7 + 6] = 7; }
  return b;
}

export function cranks() {
  const b = new Builder(600), c = BIKE.CRANK;
  b.color('4a4d51', M.METAL).tube([[-0.085, 0, 0], [0.085, 0, 0]], 0.014, 10);
  for (const s of [-1, 1]) {
    b.color('4a4d51', M.METAL).tube([[s * 0.085, 0, 0], [s * 0.095, s * 0.165, 0]], [0.013, 0.01], 8);
    b.color('151618', M.RUBBER).box(s * 0.145, s * 0.165, 0, 0.095, 0.022, 0.085);
  }
  return Object.assign(b, { origin: c });
}

/** Hands in half gloves on the grips, bare fingers and forearms, rolled sleeves. */
export function hands() {
  const b = new Builder(24000), glove = '4b463e', pad = '26241f', skinC = 'b98a6b', sleeve = '363a44';
  for (const s of [-1, 1]) {
    const P = [], part = (color, mat, a, c, ra, rb, k) => P.push({ d: (p) => capsule(p, a, c, ra, rb), k, mat, color });
    const X = (x, y, z) => [s * x, y, z];
    part(glove, M.MATTE, X(0.3, 1.068, -0.196), X(0.29, 1.082, -0.25), 0.026, 0.024, 0.02);
    part(glove, M.MATTE, X(0.262, 1.07, -0.212), X(0.254, 1.084, -0.262), 0.021, 0.02, 0.022);
    part(glove, M.MATTE, X(0.324, 1.062, -0.196), X(0.322, 1.076, -0.236), 0.019, 0.019, 0.022);
    for (let i = 0; i < 4; i++) { // bone on the back, knuckle, then three joints round the bar; only the first is gloved
      const x = 0.23 + i * 0.0305, z = -0.282 + i * 0.0135, y = 1.09 - i * 0.004, r = [0.0128, 0.0134, 0.0128, 0.0112][i];
      part(glove, M.MATTE, X(x + 0.006, y - 0.002, z + 0.05), X(x, y, z), r * 0.8, r * 1.12, 0.012);
      part(glove, M.MATTE, X(x, y, z), X(x - 0.002, y - 0.004, z - 0.02), r * 1.14, r * 1.1, 0.003);
      part(skinC, M.SKIN, X(x - 0.002, y - 0.004, z - 0.02), X(x - 0.004, y - 0.014, z - 0.043), r * 0.98, r * 0.95, 0.001);
      part(skinC, M.SKIN, X(x - 0.004, y - 0.014, z - 0.043), X(x - 0.005, y - 0.046, z - 0.038), r * 0.98, r * 0.9, 0.002);
      part(skinC, M.SKIN, X(x - 0.005, y - 0.046, z - 0.038), X(x - 0.004, y - 0.058, z - 0.004), r * 0.9, r * 0.78, 0.003);
      part('413c34', M.MATTE, X(x, y + 0.0062, z + 0.004), X(x, y + 0.0055, z - 0.008), r * 0.86, r * 0.8, 0.001);
    }
    part(glove, M.MATTE, X(0.25, 1.064, -0.216), X(0.219, 1.064, -0.252), 0.019, 0.016, 0.014);
    part(skinC, M.SKIN, X(0.219, 1.064, -0.252), X(0.203, 1.056, -0.281), 0.0142, 0.0132, 0.001);
    part(skinC, M.SKIN, X(0.203, 1.056, -0.281), X(0.196, 1.034, -0.306), 0.0134, 0.0108, 0.003);
    part(pad, M.RUBBER, X(0.304, 1.066, -0.178), X(0.308, 1.062, -0.164), 0.031, 0.032, 0.003); // the strap
    part(skinC, M.SKIN, X(0.302, 1.06, -0.165), X(0.345, 1.02, -0.04), 0.0265, 0.037, 0);
    part(skinC, M.SKIN, X(0.345, 1.02, -0.04), X(0.385, 0.985, 0.06), 0.037, 0.043, 0.02);
    const lo = [s > 0 ? 0.17 : -0.45, 0.93, -0.36], hi = [s > 0 ? 0.45 : -0.17, 1.13, 0.05];
    sculpt(b, P, lo, hi, 0.0064);
    sculpt(b, [{ d: (p) => capsule(p, X(0.368, 1.0, 0.012), X(0.45, 0.945, 0.2), 0.054, 0.066), k: 0, mat: M.MATTE, color: sleeve },
      { d: (p) => { const c = X(0.366, 1.002, 0.004); return Math.hypot(Math.hypot(p[0] - c[0], p[1] - c[1]) - 0.048, p[2] - c[2]) - 0.012; }, k: 0.012, mat: M.MATTE, color: '25262c' }], [s > 0 ? 0.28 : -0.55, 0.84, -0.06], [s > 0 ? 0.55 : -0.28, 1.09, 0.3], 0.011);
  }
  return b;
}

/** The rider as others see them: hooded top, jeans, short hair. Legs are drawn apart so that they can pedal. */
export function rider() {
  const b = new Builder(9000), P = [], top = '2b2d33', part = (color, mat, d, k) => P.push({ d, k, mat, color });
  part(top, M.MATTE, (p) => capsule([p[0] * 0.7, p[1], p[2]], [0, 1.04, 0.3], [0, 1.42, 0.1], 0.12, 0.125), 0.05);
  part('2c4368', M.MATTE, (p) => capsule([p[0] * 0.75, p[1], p[2]], [0, 0.99, 0.33], [0, 1.02, 0.29], 0.125, 0.12), 0.03);
  part(top, M.MATTE, (p) => capsule(p, [-0.13, 1.45, 0.08], [0.13, 1.45, 0.08], 0.072), 0.06);
  part(top, M.MATTE, (p) => ellipsoid(p, [0, 1.49, 0.165], [0.12, 0.075, 0.075]), 0.04);
  for (const s of [-1, 1]) {
    part(top, M.MATTE, (p) => capsule(p, [s * 0.19, 1.45, 0.07], [s * 0.36, 1.17, 0.05], 0.064, 0.054), 0.05);
    part(top, M.MATTE, (p) => capsule(p, [s * 0.36, 1.17, 0.05], [s * 0.315, 1.075, -0.13], 0.053, 0.04), 0.03);
  }
  for (const s of [-1, 1]) { // hands round the grips
    part('2a241f', M.MATTE, (p) => capsule(p, [s * 0.312, 1.07, -0.14], [s * 0.292, 1.078, -0.24], 0.036, 0.04), 0.02);
    part('2a241f', M.MATTE, (p) => capsule(p, [s * 0.245, 1.075, -0.285], [s * 0.325, 1.066, -0.25], 0.03, 0.026), 0.015);
  }
  part('c9977c', M.SKIN, (p) => capsule(p, [0, 1.5, 0.05], [0, 1.6, 0.0], 0.053), 0.02);
  part('c9977c', M.SKIN, (p) => ellipsoid(p, [0, 1.675, -0.02], [0.077, 0.112, 0.096]), 0.02);
  part('c9977c', M.SKIN, (p) => capsule(p, [0, 1.67, -0.112], [0, 1.65, -0.128], 0.012, 0.016), 0.014);
  part('c9977c', M.SKIN, (p) => Math.min(ellipsoid(p, [0.08, 1.67, 0], [0.014, 0.03, 0.022]), ellipsoid(p, [-0.08, 1.67, 0], [0.014, 0.03, 0.022])), 0.008);
  part('2a1d14', M.MATTE, (p) => Math.max(ellipsoid(p, [0, 1.702, 0.008], [0.09, 0.11, 0.106]), -(p[2] + 0.055 - (1.745 - p[1]) * 0.85)), 0);
  return sculpt(b, P, [-0.46, 0.84, -0.34], [0.46, 1.84, 0.5], 0.0165);
}
export const LEG = { THIGH: 0.43, SHIN: 0.445, HIP: [0.095, 0.97, 0.29] };
export function thigh() { return sculpt(new Builder(800), [{ d: (p) => capsule(p, [0, 0, 0], [0, -LEG.THIGH, 0], 0.092, 0.064), k: 0, mat: M.MATTE, color: '2c4368' }], [-0.12, -0.53, -0.12], [0.12, 0.12, 0.12], 0.021); }
export function shin() {
  return sculpt(new Builder(1200), [
    { d: (p) => capsule(p, [0, 0, 0], [0, -LEG.SHIN + 0.06, 0.005], 0.062, 0.05), k: 0, mat: M.MATTE, color: '2c4368' },
    { d: (p) => capsule(p, [0, -LEG.SHIN + 0.035, 0.04], [0, -LEG.SHIN + 0.02, -0.12], 0.045, 0.038), k: 0.01, mat: M.MATTE, color: '1c1d1f' },
    { d: (p) => capsule([p[0], p[1] * 2, p[2]], [0, (-LEG.SHIN - 0.012) * 2, 0.05], [0, (-LEG.SHIN - 0.012) * 2, -0.125], 0.045, 0.042), k: 0.005, mat: M.MATTE, color: 'e8e6e0' }],
  [-0.09, -0.52, -0.19], [0.09, 0.09, 0.12], 0.0155);
}
