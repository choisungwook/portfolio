// Vectors are plain arrays of three. Whatever runs every frame writes into its first argument, so that next to
// nothing is left behind for the garbage collector. Matrices are column-major Float32Array(16).

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Easing that does not depend on the frame rate: how much of the way to go in dt. */
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

export const vec = (x = 0, y = 0, z = 0) => [x, y, z];
export const set = (o, x, y, z) => {
  o[0] = x;
  o[1] = y;
  o[2] = z;
  return o;
};
export const copy = (o, a) => set(o, a[0], a[1], a[2]);
export const add = (o, a, b) => set(o, a[0] + b[0], a[1] + b[1], a[2] + b[2]);
export const sub = (o, a, b) => set(o, a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const scale = (o, a, k) => set(o, a[0] * k, a[1] * k, a[2] * k);
export const mad = (o, a, b, k) => set(o, a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k);
export const mix = (o, a, b, t) => set(o, lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (o, a, b) =>
  set(o, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
export const len = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export const dist = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
export const norm = (o, a) => scale(o, a, 1 / (len(a) || 1));
/** The part of a that is square to the unit vector n, made one long. `other` stands in when nothing is left. */
export const square = (o, a, n, other) => {
  mad(o, a, n, -dot(a, n));
  if (len(o) < 1e-5 && other) mad(o, other, n, -dot(other, n));
  return norm(o, o);
};
export const angle = (a, b) => Math.acos(clamp(dot(a, b), -1, 1));

const t0 = vec();
/** Turns a about the unit axis n. */
export function spin(o, a, n, by) {
  const c = Math.cos(by), s = Math.sin(by), d = dot(a, n) * (1 - c);
  cross(t0, n, a);
  return set(o, a[0] * c + t0[0] * s + n[0] * d, a[1] * c + t0[1] * s + n[1] * d, a[2] * c + t0[2] * s + n[2] * d);
}

// ---- turns -------------------------------------------------------------------

/** Quaternion [x, y, z, w] of the frame whose z looks back along f and whose y is near u. */
const X = vec(), Y = vec(), Z = vec();
export function facing(q, f, u) {
  scale(Z, f, -1);
  norm(Z, Z);
  cross(X, u, Z);
  norm(X, X);
  cross(Y, Z, X);
  const m00 = X[0], m11 = Y[1], m22 = Z[2], t = m00 + m11 + m22;
  let s;
  if (t > 0) {
    s = Math.sqrt(t + 1) * 2;
    q[3] = s / 4; q[0] = (Y[2] - Z[1]) / s; q[1] = (Z[0] - X[2]) / s; q[2] = (X[1] - Y[0]) / s;
  } else if (m00 > m11 && m00 > m22) {
    s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q[3] = (Y[2] - Z[1]) / s; q[0] = s / 4; q[1] = (Y[0] + X[1]) / s; q[2] = (Z[0] + X[2]) / s;
  } else if (m11 > m22) {
    s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q[3] = (Z[0] - X[2]) / s; q[0] = (Y[0] + X[1]) / s; q[1] = s / 4; q[2] = (Z[1] + Y[2]) / s;
  } else {
    s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q[3] = (X[1] - Y[0]) / s; q[0] = (Z[0] + X[2]) / s; q[1] = (Z[1] + Y[2]) / s; q[2] = s / 4;
  }
  return q;
}

/** Goes from q toward p by the share t, the short way round. */
export function toward(q, p, t) {
  let c = q[0] * p[0] + q[1] * p[1] + q[2] * p[2] + q[3] * p[3];
  const sign = c < 0 ? -1 : 1;
  c = Math.min(1, c * sign);
  let a = 1 - t, b = t;
  if (c < 0.9999) {
    const w = Math.acos(c), s = Math.sin(w);
    a = Math.sin(a * w) / s;
    b = Math.sin(b * w) / s;
  }
  let l = 0;
  for (let i = 0; i < 4; i++) {
    q[i] = q[i] * a + p[i] * b * sign;
    l += q[i] * q[i];
  }
  l = 1 / Math.sqrt(l);
  for (let i = 0; i < 4; i++) q[i] *= l;
  return q;
}

export const right = (o, [x, y, z, w]) => set(o, 1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y));
export const up = (o, [x, y, z, w]) => set(o, 2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x));
export const back = (o, [x, y, z, w]) => set(o, 2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y));

// ---- matrices ----------------------------------------------------------------

export const mat = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function multiply(o, a, b) {
  for (let c = 0; c < 16; c += 4) {
    const x = b[c], y = b[c + 1], z = b[c + 2], w = b[c + 3];
    for (let r = 0; r < 4; r++) o[c + r] = a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r] * w;
  }
  return o;
}

/** Three axes, then where they stand. */
export function basis(o, x, y, z, p) {
  o[0] = x[0]; o[1] = x[1]; o[2] = x[2]; o[3] = 0;
  o[4] = y[0]; o[5] = y[1]; o[6] = y[2]; o[7] = 0;
  o[8] = z[0]; o[9] = z[1]; o[10] = z[2]; o[11] = 0;
  o[12] = p[0]; o[13] = p[1]; o[14] = p[2]; o[15] = 1;
  return o;
}

/** World to view for an eye at the origin, because the world is drawn relative to the eye. */
export function viewOf(o, x, y, z) {
  o[0] = x[0]; o[1] = y[0]; o[2] = z[0]; o[3] = 0;
  o[4] = x[1]; o[5] = y[1]; o[6] = z[1]; o[7] = 0;
  o[8] = x[2]; o[9] = y[2]; o[10] = z[2]; o[11] = 0;
  o[12] = o[13] = o[14] = 0; o[15] = 1;
  return o;
}

export function perspective(o, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  o.fill(0);
  o[0] = f / aspect;
  o[5] = f;
  o[10] = (far + near) / (near - far);
  o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}

// ---- chance ------------------------------------------------------------------

/** Small random numbers that repeat for a seed (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const perm = new Uint8Array(512);
{
  const r = rng(1969);
  const p = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1)), k = p[i];
    p[i] = p[j];
    p[j] = k;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
/** Smooth noise, about -1..1. `period`, a power of two, makes it repeat. */
export function noise2(x, y, period = 256) {
  const xf = Math.floor(x), yf = Math.floor(y), m = period - 1;
  const fx = x - xf, fy = y - yf;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const xi = xf & m, yi = yf & m, xj = (xi + 1) & m, yj = (yi + 1) & m;
  const a = perm[perm[xi] + yi], b = perm[perm[xj] + yi], c = perm[perm[xi] + yj], d = perm[perm[xj] + yj];
  return (lerp(lerp(a, b, u), lerp(c, d, u), v) / 127.5) - 1;
}
export function fbm2(x, y, octaves, period = 256) {
  let s = 0, a = 0.5;
  for (let i = 0; i < octaves; i++) {
    s += a * noise2(x, y, period);
    x *= 2;
    y *= 2;
    if (period < 256) period *= 2;
    a *= 0.5;
  }
  return s;
}
