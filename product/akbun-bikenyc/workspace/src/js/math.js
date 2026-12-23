// Column-major 4x4 matrices, seeded randomness, and small scalar helpers.

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, rate, dt) => lerp(b, a, Math.exp(-rate * dt));
export const wrapAngle = (a) => a - TAU * Math.round(a / TAU);

/** mulberry32: a small seeded generator, so the same city grows every time. */
export function rng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (a, b) => a + (b - a) * next();
  next.int = (n) => Math.floor(next() * n);
  next.pick = (list) => list[Math.floor(next() * list.length)];
  return next;
}

export const hash2 = (x, z) => {
  let h = Math.imul(Math.round(x * 8), 374761393) ^ Math.imul(Math.round(z * 8), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};

export const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

export const chain = (...ms) => ms.reduce(mul);

export const translate = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
export const scale = (x, y = x, z = x) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);

export function rotX(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); }
export function rotY(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); }
export function rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }

export function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), k = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * k, -1, 0, 0, 2 * far * near * k, 0]);
}

export function ortho(l, r, b, t, n, f) {
  return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0,
    -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
}

export const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add3 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** View matrix from a camera position and its forward and up directions. */
export function view(eye, forward, up) {
  const f = norm3(forward), r = norm3(cross3(f, up)), u = cross3(r, f);
  return new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0,
    -dot3(r, eye), -dot3(u, eye), dot3(f, eye), 1]);
}

export function invert(m) {
  const o = new Float32Array(16), a = Array.from(m), inv = Array.from(identity());
  for (let i = 0; i < 4; i++) {
    let p = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(a[i * 4 + r]) > Math.abs(a[i * 4 + p])) p = r;
    for (let c = 0; c < 4; c++) {
      [a[c * 4 + i], a[c * 4 + p]] = [a[c * 4 + p], a[c * 4 + i]];
      [inv[c * 4 + i], inv[c * 4 + p]] = [inv[c * 4 + p], inv[c * 4 + i]];
    }
    const d = 1 / a[i * 4 + i];
    for (let c = 0; c < 4; c++) { a[c * 4 + i] *= d; inv[c * 4 + i] *= d; }
    for (let r = 0; r < 4; r++) if (r !== i) {
      const k = a[i * 4 + r];
      for (let c = 0; c < 4; c++) { a[c * 4 + r] -= k * a[c * 4 + i]; inv[c * 4 + r] -= k * inv[c * 4 + i]; }
    }
  }
  o.set(inv);
  return o;
}

export const transform = (m, p, w = 1) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12] * w,
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13] * w,
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] * w,
  m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15] * w];

/** Six frustum planes, for box culling. */
export function frustum(vp) {
  const planes = [];
  for (let i = 0; i < 3; i++) for (const s of [1, -1]) {
    planes.push([vp[3] + s * vp[i], vp[7] + s * vp[4 + i], vp[11] + s * vp[8 + i], vp[15] + s * vp[12 + i]]);
  }
  return planes;
}
