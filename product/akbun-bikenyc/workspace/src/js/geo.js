// Plane geometry for streets, blocks and lots.
// A polygon is a list of {x, z, t}: t tags the edge that starts at that vertex
// (a road index, or a negative number for an edge no street touches).
// Every polygon has positive area in the (x, z) plane, so inward is (-dz, dx).

export function area(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
}

export function centroid(poly) {
  let x = 0, z = 0;
  for (const p of poly) { x += p.x; z += p.z; }
  return { x: x / poly.length, z: z / poly.length };
}

export function bounds(poly) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of poly) { x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z); x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z); }
  return { x0, z0, x1, z1 };
}

/** Keep the part where nx*x + nz*z <= d. The cut edge gets `tag`. */
export function clip(poly, nx, nz, d, tag = -1) {
  const out = [], n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    const a = nx * p.x + nz * p.z - d, b = nx * q.x + nz * q.z - d;
    if (a <= 0) out.push(p);
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const k = a / (a - b);
      out.push({ x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k, t: a < 0 ? tag : p.t });
    } else if (a === 0 && b > 0) out[out.length - 1] = { x: p.x, z: p.z, t: tag };
  }
  return tidy(out);
}

/** Drop repeated vertices. */
export function tidy(poly, eps = 0.02) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    if (Math.hypot(p.x - q.x, p.z - q.z) > eps) out.push(p);
  }
  return out.length >= 3 ? out : [];
}

export function isConvex(poly, eps = 1e-3) {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], c = poly[(i + 2) % poly.length];
    const ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z;
    if (ux * vz - uz * vx < -eps * Math.hypot(ux, uz) * Math.hypot(vx, vz)) return false;
  }
  return true;
}

/** Move every edge inward by inset(edge). Convex shapes clip; others offset and meet. */
export function inset(poly, by) {
  const amount = typeof by === 'function' ? by : () => by;
  const n = poly.length;
  if (isConvex(poly)) {
    let out = poly;
    for (let i = 0; i < n && out.length; i++) {
      const p = poly[i], q = poly[(i + 1) % n], l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
      const nx = (q.z - p.z) / l, nz = -(q.x - p.x) / l;
      out = clip(out, nx, nz, nx * p.x + nz * p.z - amount(p, i), p.t);
    }
    return out;
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = poly[(i + n - 1) % n], p = poly[i], q = poly[(i + 1) % n];
    const l0 = Math.hypot(p.x - o.x, p.z - o.z) || 1, l1 = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    const ax = (p.x - o.x) / l0, az = (p.z - o.z) / l0, bx = (q.x - p.x) / l1, bz = (q.z - p.z) / l1;
    const w0 = amount(o, (i + n - 1) % n), w1 = amount(p, i), det = ax * bz - az * bx;
    if (Math.abs(det) < 0.08) { const w = (w0 + w1) / 2; out.push({ x: p.x - (az + bz) / 2 * w, z: p.z + (ax + bx) / 2 * w, t: p.t }); continue; }
    const px = o.x - az * w0, pz = o.z + ax * w0, qx = p.x - bz * w1, qz = p.z + bx * w1;
    const k = ((qx - px) * bz - (qz - pz) * bx) / det;
    out.push({ x: px + ax * k, z: pz + az * k, t: p.t });
  }
  return area(out) > 0 && area(out) < area(poly) ? tidy(out) : [];
}

export function inside(poly, x, z) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

/** Nearest point of the segment p-q: its parameter and distance. */
export function toSegment(x, z, p, q) {
  const dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz || 1;
  const k = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / l2));
  return { k, d: Math.hypot(x - p.x - dx * k, z - p.z - dz * k) };
}

/** Round corners sharper than a few degrees with a short arc. */
export function roundCorners(poly, radius) {
  const out = [], n = poly.length;
  for (let i = 0; i < n; i++) {
    const o = poly[(i + n - 1) % n], p = poly[i], q = poly[(i + 1) % n];
    const l0 = Math.hypot(o.x - p.x, o.z - p.z), l1 = Math.hypot(q.x - p.x, q.z - p.z);
    const ax = (o.x - p.x) / l0, az = (o.z - p.z) / l0, bx = (q.x - p.x) / l1, bz = (q.z - p.z) / l1;
    if (ax * bx + az * bz < -0.97) { out.push(p); continue; }
    const r = Math.min(radius, l0 * 0.4, l1 * 0.4);
    for (let s = 0; s <= 4; s++) {
      const t = s / 4, u = 1 - t;
      out.push({ x: p.x + (ax * u * u + bx * t * t) * r, z: p.z + (az * u * u + bz * t * t) * r, t: s < 4 ? -2 : p.t });
    }
  }
  return out;
}

/** Ear clipping. Returns vertex index triples. */
export function triangulate(poly) {
  const idx = poly.map((_, i) => i), tris = [];
  let guard = poly.length * poly.length;
  while (idx.length > 3 && guard-- > 0) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = poly[ia], b = poly[ib], c = poly[ic];
      if ((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x) <= 1e-9) continue;
      let ok = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        const p = poly[j];
        if ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) >= 0
          && (c.x - b.x) * (p.z - b.z) - (c.z - b.z) * (p.x - b.x) >= 0
          && (a.x - c.x) * (p.z - c.z) - (a.z - c.z) * (p.x - c.x) >= 0) { ok = false; break; }
      }
      if (!ok) continue;
      tris.push(ia, ib, ic);
      idx.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) idx.splice(0, 1);
  }
  if (idx.length === 3) tris.push(idx[0], idx[1], idx[2]);
  return tris;
}
