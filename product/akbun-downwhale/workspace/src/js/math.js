// Vectors are plain arrays, matrices are column-major Float32Array(16).

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent easing: how much of the way to go in dt. */
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
export const wrapAngle = (a) => a - TAU * Math.round(a / TAU);

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const mad = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** The part of a that is square to the unit vector n. */
export const reject = (a, n) => mad(a, n, -dot(a, n));

/** Small, seedable random numbers (mulberry32). */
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

// ---- noise -----------------------------------------------------------------

const perm = new Uint8Array(512);
{
  const r = rng(20261223);
  const p = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const GX = Float32Array.from({ length: 16 }, (_, i) => Math.cos((i / 16) * TAU) * 1.45);
const GY = Float32Array.from({ length: 16 }, (_, i) => Math.sin((i / 16) * TAU) * 1.45);

/** Gradient noise, about -1..1. `period` makes it tile (a power of two up to 256). */
export function noise2(x, y, period = 256) {
  const xf = Math.floor(x);
  const yf = Math.floor(y);
  const m = period - 1;
  const xi = xf & m;
  const yi = yf & m;
  const xj = (xi + 1) & m;
  const yj = (yi + 1) & m;
  const fx = x - xf;
  const fy = y - yf;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = perm[perm[xi] + yi] & 15;
  const b = perm[perm[xj] + yi] & 15;
  const c = perm[perm[xi] + yj] & 15;
  const d = perm[perm[xj] + yj] & 15;
  const n0 = GX[a] * fx + GY[a] * fy;
  const n1 = GX[b] * (fx - 1) + GY[b] * fy;
  const n2 = GX[c] * fx + GY[c] * (fy - 1);
  const n3 = GX[d] * (fx - 1) + GY[d] * (fy - 1);
  const p = n0 + (n1 - n0) * u;
  return p + (n2 + (n3 - n2) * u - p) * v;
}

export function fbm2(x, y, octaves, period = 256) {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < octaves; i++) {
    s += a * noise2(x, y, period);
    x = x * 2 + (period < 256 ? 0 : 17.3);
    y = y * 2 + (period < 256 ? 0 : 5.7);
    if (period < 256) period *= 2;
    a *= 0.5;
  }
  return s;
}

/** Sharp crests, 0..1: what bare rock looks like from far away. */
export function ridge2(x, y, octaves) {
  let s = 0;
  let a = 0.55;
  let w = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(noise2(x, y));
    n = n * n * w;
    w = clamp(n * 1.8);
    s += n * a;
    x = x * 2.07 + 31.1;
    y = y * 2.07 + 11.9;
    a *= 0.48;
  }
  return s;
}

/** Value noise in 3D, 0..1, tiling at `period`. */
export function noise3(x, y, z, period) {
  const xf = Math.floor(x), yf = Math.floor(y), zf = Math.floor(z);
  const m = period - 1;
  let u = x - xf, v = y - yf, w = z - zf;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  w = w * w * (3 - 2 * w);
  const h = (i, j, k) => perm[perm[perm[(xf + i) & m] + ((yf + j) & m)] + ((zf + k) & m)] / 255;
  const a = lerp(lerp(h(0, 0, 0), h(1, 0, 0), u), lerp(h(0, 1, 0), h(1, 1, 0), u), v);
  const b = lerp(lerp(h(0, 0, 1), h(1, 0, 1), u), lerp(h(0, 1, 1), h(1, 1, 1), u), v);
  return lerp(a, b, w);
}

// ---- matrices --------------------------------------------------------------

export const identity = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function multiply(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}

/** Rotation from three axes, then translation. */
export const basis = (x, y, z, p) =>
  new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, p[0], p[1], p[2], 1]);

/** Inverse of a rotation + translation. */
export function rigidInverse(m) {
  const x = [m[0], m[1], m[2]];
  const y = [m[4], m[5], m[6]];
  const z = [m[8], m[9], m[10]];
  const p = [m[12], m[13], m[14]];
  return new Float32Array([
    x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, p), -dot(y, p), -dot(z, p), 1,
  ]);
}

export const transform = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
];

export function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const o = new Float32Array(16);
  o[0] = f / aspect;
  o[5] = f;
  o[10] = (far + near) / (near - far);
  o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}

export function ortho(w, h, near, far) {
  const o = identity();
  o[0] = 1 / w;
  o[5] = 1 / h;
  o[10] = -2 / (far - near);
  o[14] = -(far + near) / (far - near);
  return o;
}

/** Camera-to-world of an eye that looks at a point, rolled about its view axis. */
export function lookAt(eye, target, roll = 0) {
  const z = norm(sub(eye, target));
  let x = norm(cross([0, 1, 0], z));
  let y = cross(z, x);
  if (roll) {
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    [x, y] = [mad(mul(x, c), y, s), mad(mul(y, c), x, -s)];
  }
  return basis(x, y, z, eye);
}
