// All GLSL. Positions reach the card relative to the eye, or as metres from the centre of the Moon with
// uEye taken off. Colours are light until out_() turns them into what a screen wants. Nothing is `flat`.

import { N, R, SITE, SUN, TILES } from './ground.js';
import { BONES } from './suit.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp samplerCube;
precision highp sampler2DShadow;
precision highp sampler2DArray;
#define R ${f(R)}
const vec3 SUN = vec3(${SUN.map((x) => x.toFixed(5)).join(', ')});
`;

const NOISE = `
uint mixed(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
vec4 rand4(ivec3 p, uint seed) {
  uint h = mixed(uint(p.x) + mixed(uint(p.y) + mixed(uint(p.z) + seed)));
  uint k = mixed(h + 77u);
  return vec4(uvec4(h & 0xffffu, h >> 16u, k & 0xffffu, k >> 16u)) / 65535.0;
}
float noise(vec3 p) {
  ivec3 i = ivec3(floor(p)); vec3 u = fract(p); u = u * u * (3.0 - 2.0 * u);
  float a = mix(rand4(i, 1u).x, rand4(i + ivec3(1, 0, 0), 1u).x, u.x), b = mix(rand4(i + ivec3(0, 1, 0), 1u).x, rand4(i + ivec3(1, 1, 0), 1u).x, u.x);
  float c = mix(rand4(i + ivec3(0, 0, 1), 1u).x, rand4(i + ivec3(1, 0, 1), 1u).x, u.x), d = mix(rand4(i + ivec3(0, 1, 1), 1u).x, rand4(i + ivec3(1, 1, 1), 1u).x, u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z) * 2.0 - 1.0;
}
float fbm(vec3 p, int n) { float s = 0.0, a = 0.5; for (int i = 0; i < n; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
`;

const OUT = `
out vec4 color;
// Black is most of the picture, so a grain finer than one step of the screen hides the edges of dark bands.
float grain() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; }
vec4 out_(vec3 c, float a) {
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  return vec4(c + grain() / 255.0, a);
}
`;

// Only the traveller and the flag throw this shadow; stones and slopes have theirs worked out beforehand.
const SHADOW = `
uniform sampler2DShadow uShade; uniform mat4 uShadeAt; uniform float uShadeOn;
float shade(vec3 p, vec3 n) {
  if (uShadeOn < 0.5) return 1.0;
  vec4 q = uShadeAt * vec4(p + n * 0.02, 1.0);
  vec3 s = q.xyz * 0.5 + 0.5;
  if (any(greaterThan(abs(q.xyz), vec3(0.98)))) return 1.0;
  float t = 1.0 / float(textureSize(uShade, 0).x);
  s.z -= 0.0004;
  return 0.25 * (texture(uShade, s + vec3(-t, -t, 0) * 0.6) + texture(uShade, s + vec3(t, -t, 0) * 0.6) + texture(uShade, s + vec3(-t, t, 0) * 0.6) + texture(uShade, s + vec3(t, t, 0) * 0.6));
}
`;

const QUAD = `${HEAD}
out vec2 vAt;
void main() { vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0; gl_Position = vec4(vAt, 0.9999, 1.0); }`;

// ---- sky ---------------------------------------------------------------------

const band = [QUAD, `${HEAD}${NOISE}${OUT}
in vec2 vAt; uniform vec3 uRight, uUp, uBack; uniform vec2 uLens; uniform samplerCube uMoon;
void main() {
  vec3 d = normalize(uRight * vAt.x * uLens.x + uUp * vAt.y * uLens.y - uBack);
  // The Milky Way: smooth, with dust borrowed from the picture of the Moon at its coarsest.
  vec3 axis = normalize(vec3(0.62, 0.35, -0.7));
  float h = dot(d, axis), along = dot(d, normalize(vec3(0.7, 0.1, 0.67)));
  float dust = noise(d * 5.0) * 0.6 + noise(d * 11.0 + 3.0) * 0.4;
  float b = exp(-h * h * 26.0) * (0.45 + 0.55 * smoothstep(-0.6, 1.0, along));
  float lane = h * 13.0 + dust * 1.3; b *= 1.0 - 0.75 * exp(-lane * lane);
  vec3 c = mix(vec3(0.0030, 0.0036, 0.0055), vec3(0.0068, 0.0058, 0.0052), smoothstep(-0.2, 0.9, along)) * b * (0.8 + 0.5 * dust);
  color = out_(c + vec3(0.00018, 0.0002, 0.0003), 1.0);
}`];

const stars = [`${HEAD}
layout(location = 0) in vec3 aDir; layout(location = 1) in vec4 aTint;
uniform mat4 uProj, uTurn; uniform float uDot; out vec4 vTint;
void main() {
  gl_Position = uProj * vec4(mat3(uTurn) * aDir, 1.0); gl_Position.z = gl_Position.w * 0.9998;
  float size = uDot * (1.25 + 2.5 * aTint.a * aTint.a);
  gl_PointSize = max(size, 1.8); vTint = vec4(aTint.rgb, aTint.a * min(1.0, size * size / 3.2));
}`, `${HEAD}
in vec4 vTint; out vec4 color;
void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float k = exp(-dot(p, p) * 3.2) - 0.04; color = vec4(vTint.rgb * vTint.a * max(k, 0.0) * 1.7, 1.0); }`];

/** Something round and far away on a square that faces the eye. */
const FAR = `${HEAD}
uniform mat4 uProj, uTurn; uniform vec3 uAt, uSide, uOver; uniform float uSize; out vec2 vAt;
void main() {
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  gl_Position = uProj * vec4(mat3(uTurn) * (uAt + (uSide * vAt.x + uOver * vAt.y) * uSize), 1.0); gl_Position.z = gl_Position.w * 0.9997;
}`;

const planet = [FAR, `${HEAD}${NOISE}${OUT}
in vec2 vAt; uniform vec3 uAt, uSide, uOver, uAxis; uniform float uPad; uniform int uKind;
float ringAt(float d) {
  float a = smoothstep(1.32, 1.42, d) * (1.0 - smoothstep(2.22, 2.3, d));
  a *= 0.35 + 0.65 * smoothstep(1.5, 1.62, d);
  a *= 1.0 - 0.92 * smoothstep(1.90, 1.915, d) * (1.0 - smoothstep(1.985, 2.0, d));
  return a * (0.72 + 0.28 * sin(d * 61.0) * sin(d * 23.0 + 1.0));
}
void main() {
  vec2 p = vAt * uPad; float d2 = dot(p, p), d = sqrt(d2), px = fwidth(d) + 1e-5;
  float disc = 1.0 - smoothstep(1.0 - px, 1.0 + px, d);
  if (uKind != 0 && d > 1.25) discard;
  vec3 look = normalize(uAt);
  vec3 n = uSide * p.x + uOver * p.y - look * sqrt(max(0.0, 1.0 - d2));
  n = normalize(n);
  float light = smoothstep(-0.08, 1.0, dot(n, SUN));
  float lat = dot(n, uAxis); vec3 c = vec3(0.0); float a = disc;
  if (disc > 0.0) {
    if (uKind == 0) {
      float w = fbm(n * vec3(2.0, 5.0, 2.0), 4), y = lat * 7.0 + w * 0.75;
      float s = 0.5 + 0.5 * sin(y * 2.2 + 0.6 * sin(y * 5.1));
      c = mix(vec3(0.44, 0.29, 0.19), vec3(0.80, 0.66, 0.47), s);
      c = mix(c, vec3(0.55, 0.33, 0.24), 0.5 * smoothstep(0.62, 0.9, 0.5 + 0.5 * sin(y * 0.9 + 1.0)));
      c *= light * (0.35 + 0.65 * max(0.0, -dot(n, look)));
    } else if (uKind == 1) {
      float land = smoothstep(0.02, 0.12, fbm(n * 1.9 + 4.0, 5)), ice = smoothstep(0.80, 0.9, abs(lat) + 0.1 * noise(n * 6.0));
      vec3 warp = n + 0.35 * vec3(noise(n * 3.0), noise(n * 3.0 + 9.0), noise(n * 3.0 + 5.0));
      float cloud = smoothstep(0.0, 0.42, fbm(warp * vec3(3.2, 5.2, 3.2), 5));
      c = mix(vec3(0.012, 0.055, 0.17), mix(vec3(0.07, 0.12, 0.045), vec3(0.3, 0.22, 0.12), smoothstep(0.0, 0.5, noise(n * 4.0) + 0.3)), land);
      c = mix(c, vec3(0.8), max(ice, cloud * 0.9));
      float edge = pow(1.0 - max(0.0, -dot(n, look)), 2.5);
      c = (c * 1.15 + vec3(0.12, 0.3, 0.75) * edge) * light;
    } else if (uKind == 2) {
      float m = fbm(n * 2.6, 5);
      c = mix(vec3(0.34, 0.13, 0.06), vec3(0.6, 0.3, 0.16), smoothstep(-0.35, 0.35, m)) * light;
      c = mix(c, vec3(0.8) * light, smoothstep(0.92, 0.96, lat));
    } else {
      c = mix(vec3(0.10, 0.27, 0.31), vec3(0.30, 0.50, 0.50), 0.5 + 0.5 * sin(lat * 9.0 + 0.4 * noise(n * 3.0))) * light;
    }
  }
  if (uKind == 1 || uKind == 3) {
    // Air, seen against the black.
    float air = exp(-max(0.0, d - 1.0) * 34.0) * (1.0 - disc) * smoothstep(-0.25, 0.7, dot(n, SUN));
    c += (uKind == 1 ? vec3(0.10, 0.26, 0.62) : vec3(0.08, 0.2, 0.22)) * air * 0.6; a = max(a, air * 0.5);
  }
  if (uKind == 0) {
    vec3 q = uSide * p.x + uOver * p.y; float t = -dot(q, uAxis) / dot(look, uAxis); q += look * t;
    float far = length(q), k = ringAt(far);
    bool hidden = d2 < 1.0 && t > -sqrt(1.0 - d2);
    if (k > 0.0 && !hidden) {
      float s = dot(q, SUN), sh = s < 0.0 ? smoothstep(0.96, 1.04, length(q - SUN * s)) : 1.0;
      vec3 rc = mix(vec3(0.55, 0.46, 0.36), vec3(0.72, 0.66, 0.58), smoothstep(1.4, 2.2, far)) * (0.02 + 0.55 * sh);
      c = mix(c, rc, k); a = max(a, k);
    }
  }
  if (a < 0.003) discard;
  color = out_(c * 0.8, a);
}`];

const sun = [FAR, `${HEAD}${OUT}
in vec2 vAt; uniform float uGlow, uDisc;
void main() {
  float d = length(vAt); if (d > 1.0) discard;
  if (uDisc > 0.5) { color = vec4(1.0, 0.985, 0.95, 1.0 - smoothstep(0.93, 1.0, d)); return; }
  // No air, so no blue and no haze: only what a visor does to a point of light.
  float a = atan(vAt.y, vAt.x), g = 0.0021 / (d * d + 0.0016) * (1.0 - smoothstep(0.2, 0.75, d));
  float ray = pow(abs(cos(a * 3.0 + 0.4)), 90.0) * exp(-d * 7.0) * 0.55 + pow(abs(cos(a * 3.0 + 1.1)), 200.0) * exp(-d * 11.0) * 0.4;
  float off = (d - 0.62) * 34.0, ring = exp(-off * off) * 0.010;
  vec3 c = vec3(1.0, 0.95, 0.86) * (g + ray) + vec3(0.7, 0.85, 1.0) * ring;
  color = vec4((1.0 - exp(-c * 1.3)) * uGlow + grain() / 255.0, 1.0);
}`];

// ---- the Moon ------------------------------------------------------------------

/** One side of a cube of pictures: which way the ground tilts and how bright it is. Drawn once. */
const bake = [`${HEAD}
out vec2 vAt; void main() { vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0; gl_Position = vec4(vAt, 0.0, 1.0); }`, `${HEAD}${NOISE}
in vec2 vAt; out vec4 color; uniform vec3 uFace, uS, uT;
vec3 lean = vec3(0.0); float bright = 0.0;
void craters(vec3 d, float freq, uint seed, float deep, float share) {
  vec3 p = d * freq; ivec3 c = ivec3(floor(p));
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    ivec3 i = c + ivec3(x, y, z); vec4 r = rand4(i, seed);
    vec3 q = vec3(i) + r.xyz; float l = length(q);
    if (abs(l - freq) > 0.45 || r.w > share) continue;
    q *= freq / l; float rad = 0.13 + 0.32 * r.w / share, far = length(p - q) / rad;
    if (far >= 2.0) continue;
    // Slope of a bowl with a raised rim, and brighter dust thrown out of the young ones.
    float s = far < 1.0 ? 1.7 * far * (1.0 - smoothstep(0.72, 1.05, far)) - 1.0 * smoothstep(0.75, 0.95, far) * (1.0 - smoothstep(0.95, 1.02, far)) : -0.42 * (2.0 - far) * (2.0 - far);
    if (far < 1.0) lean *= smoothstep(0.86, 1.0, far); // a new crater wipes out what was there
    lean += (p - q) / (far * rad + 1e-4) * s * deep;
    if (r.x > 0.86) bright += 0.16 * exp(-far * 1.6);
  }
}
void rays(vec3 d, vec3 at, float size) {
  vec3 q = d - at * dot(d, at); float far = acos(clamp(dot(d, at), -1.0, 1.0)) / size;
  vec3 a = normalize(cross(at, vec3(0.3, 0.8, 0.5))), b = cross(at, a); float w = atan(dot(q, b), dot(q, a));
  float s = noise(vec3(cos(w) * 7.0, sin(w) * 7.0, size * 90.0)) + 0.5 * noise(vec3(cos(w) * 21.0, sin(w) * 21.0, 4.0));
  bright += 0.34 * smoothstep(0.15, 0.75, s) * exp(-far * 0.42) * smoothstep(0.7, 1.4, far) + 0.3 * exp(-far * far * 1.4);
}
void main() {
  vec3 d = normalize(uFace + uS * vAt.x + uT * vAt.y);
  float sea = smoothstep(-0.03, 0.16, fbm(d * 1.55 + vec3(3.1, 0.4, 1.7), 5) + 0.05 * noise(d * 9.0));
  float rough = 1.0 - 0.62 * sea;
  craters(d, 4.0, 11u, 0.42 * rough, 0.4); craters(d, 8.5, 12u, 0.45 * rough, 0.42); craters(d, 18.0, 13u, 0.42 * rough, 0.5);
  craters(d, 39.0, 14u, 0.34 * rough, 0.6); craters(d, 83.0, 15u, 0.28, 0.6); craters(d, 170.0, 16u, 0.22, 0.6);
  rays(d, normalize(vec3(-0.42, 0.80, 0.42)), 0.07); rays(d, normalize(vec3(0.75, 0.35, -0.5)), 0.05); rays(d, normalize(vec3(-0.2, -0.6, -0.8)), 0.06); rays(d, normalize(vec3(0.1, 0.55, 0.95)), 0.035);
  float a = mix(0.66, 0.33, sea) + 0.11 * fbm(d * 14.0, 4) + 0.05 * fbm(d * 70.0, 3) + bright * (1.0 - 0.4 * sea);
  vec3 n = normalize(d - (lean - d * dot(lean, d)) * 0.75);
  color = vec4(n * 0.5 + 0.5, clamp(a, 0.0, 1.0));
}`];

const PLACE = `
uniform sampler2D uLook; uniform sampler2DArray uTiles; uniform samplerCube uMoon; uniform vec3 uEye; uniform float uGlare;
const float SITE = ${f(SITE)}; const vec2 TILE = vec2(${TILES.map((t) => f(t.size)).join(', ')});
vec2 plane(vec3 d) { float h = length(d.xz); return h > 1e-6 ? d.xz * (atan(h, d.y) * R / h) : d.xz * R; }
/** p: relative to the eye. d: from the middle of the Moon, one long. */
vec3 moon(vec3 p, vec3 d, vec2 uv, float shadow) {
  float far = length(p); vec3 v = -p / far;
  vec4 globe = texture(uMoon, d); vec3 n = normalize(globe.xyz * 2.0 - 1.0); float sunny = 1.0, tone = globe.a;
  float near = 1.0 - smoothstep(SITE * 0.80, SITE * 0.97, length(uv));
  if (d.y > 0.0 && near > 0.0) {
    vec3 look = texture(uLook, uv / (2.0 * SITE) + 0.5).xyz;
    vec2 s = (look.xy - 0.5) * 2.0; sunny = mix(1.0, look.z, near);
    float fine = 1.0 - smoothstep(60.0, 420.0, far), wide = 1.0 - smoothstep(150.0, 900.0, far);
    if (wide > 0.0) {
      vec4 a = texture(uTiles, vec3(uv / TILE.x, 0.0)), b = texture(uTiles, vec3(uv / TILE.y, 1.0));
      float ring = smoothstep(6.0, 13.0, length(uv - uRing));
      s += ((a.xy - 0.502) * fine + (b.xy - 0.502) * wide) * 2.55 * ring;
      sunny *= mix(1.0, a.z, fine * ring) * mix(1.0, b.z, wide * ring);
      float grit = 1.0 - smoothstep(7.0, 34.0, far);
      if (grit > 0.0) {
        // The same square again, small: clods and pits of a hand's width.
        vec4 g = texture(uTiles, vec3(uv.yx / 4.7, 1.0)), k = texture(uTiles, vec3(uv / 1.9 + 0.37, 0.0));
        s += ((g.yx - 0.502) * 0.8 + (k.xy - 0.502) * 0.6) * grit; sunny *= mix(1.0, 0.45 + 0.55 * g.z, grit); tone *= 1.0 + (g.w + k.w - 1.0) * 0.4 * grit;
      }
      tone *= 1.0 + ((a.w - 0.5) * 0.5 * fine + (b.w - 0.5) * 0.4 * wide);
    }
    // Up close the pattern of the globe is only a blur, so the tone settles.
    tone = mix(tone, 0.5 + (tone - 0.5) * 0.45, near * wide);
    vec3 eu = normalize(vec3(1, 0, 0) - d * d.x), ev = normalize(vec3(0, 0, 1) - d * d.z);
    n = normalize(mix(n, normalize(d - eu * s.x - ev * s.y), near));
  }
  float m0 = max(0.0, dot(n, SUN)), m1 = max(0.02, dot(n, v)), day = smoothstep(-0.02, 0.05, dot(d, SUN));
  // Dust sends light back where it came from: no dark edge, and a glow around your own shadow.
  float lit = mix(m0, 1.6 * m0 / (m0 + m1), 0.55) * day * sunny * shadow;
  float phase = acos(clamp(dot(v, SUN), -1.0, 1.0));
  lit *= 1.0 + 0.75 * exp(-phase * 7.0) + 0.25 * exp(-phase * 1.6);
  vec3 c = tone * vec3(1.0, 0.972, 0.93) * lit * 0.95 * uGlare;
  return c + tone * vec3(0.0032, 0.0042, 0.0064) * (0.6 + 0.4 * dot(n, d));
}
`;
const RINGAT = 'uniform vec2 uRing;\n';

const globe = [`${HEAD}
layout(location = 0) in vec3 aDir; uniform mat4 uProj, uTurn; uniform vec3 uEye; out vec3 vP, vD;
void main() { vD = aDir; vP = aDir * R - uEye; gl_Position = uProj * vec4(mat3(uTurn) * vP, 1.0); gl_Position.z = gl_Position.w * 0.9996; }`,
`${HEAD}${OUT}${RINGAT}${PLACE}
in vec3 vP, vD;
void main() { vec3 d = normalize(vD); color = out_(moon(vP, d, plane(d), 1.0), 1.0); }`];

export const LEVELS = 9;
export const HALF = 48; // cells from the middle of a grid to its edge; a multiple of 4
const land = [`${HEAD}
layout(location = 0) in vec2 aGrid;
uniform mat4 uProj, uTurn; uniform vec3 uEye; uniform vec2 uMid, uRing; uniform float uCell, uRelief, uFirst;
uniform sampler2D uHeight, uSmall; out vec3 vP; out vec2 vUv, vIn;
const float SITE = ${f(SITE)}, N = ${f(N)};
float broad(vec2 uv) {
  vec2 x = (uv + SITE) / (2.0 * SITE) * N, i = floor(x), t = x - i, t2 = t * t, t3 = t2 * t;
  if (any(lessThan(x, vec2(1.0))) || any(greaterThan(x, vec2(N - 2.0)))) return 0.0;
  vec2 w0 = (1.0 - t) * (1.0 - t) * (1.0 - t) / 6.0, w1 = (3.0 * t3 - 6.0 * t2 + 4.0) / 6.0, w3 = t3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 a = w0 + w1, b = w2 + w3, p = (i - 0.5 + w1 / a) / N, q = (i + 1.5 + w3 / b) / N;
  return a.y * (a.x * textureLod(uHeight, vec2(p.x, p.y), 0.0).r + b.x * textureLod(uHeight, vec2(q.x, p.y), 0.0).r)
       + b.y * (a.x * textureLod(uHeight, vec2(p.x, q.y), 0.0).r + b.x * textureLod(uHeight, vec2(q.x, q.y), 0.0).r);
}
void main() {
  float cell = uCell * exp2(float(gl_InstanceID));
  vec2 g = aGrid - ${f(HALF)}, o = floor(uMid / (2.0 * cell)) * 2.0 * cell, uv = o + g * cell;
  vec2 off = abs(uv - uMid) / (${f(HALF)} * cell);
  // Toward its edge every grid takes the shape of the coarser one around it, so that no gap opens.
  uv -= fract(g * 0.5) * 2.0 * cell * smoothstep(0.66, 0.9, max(off.x, off.y));
  vec2 io = floor(uMid / cell) * cell; // the grid inside this one, half the size
  vIn = gl_InstanceID == 0 ? vec2(9.0) : (uv - io) / (${f(HALF / 2)} * cell);
  float s = length(uv), a = min(s / R, 3.1), k = s > 1e-4 ? sin(a) / s : 1.0 / R;
  vec3 d = vec3(uv.x * k, cos(a), uv.y * k);
  float h = broad(uv), far = length(uv - uMid);
  float fine = (1.0 - smoothstep(35.0, 90.0, far)) * smoothstep(6.0, 13.0, length(uv - uRing));
  if (fine > 0.0) h += fine * (textureLod(uSmall, uv / ${f(TILES[0].size)} + 0.5 / 256.0, 0.0).r + textureLod(uSmall, uv / ${f(TILES[1].size)} + 0.5 / 256.0, 0.0).g);
  vP = d * (R + h * uRelief) - uEye; vUv = uv;
  gl_Position = uProj * vec4(mat3(uTurn) * vP, 1.0);
}`, `${HEAD}${OUT}${RINGAT}${SHADOW}${PLACE}
in vec3 vP; in vec2 vUv, vIn;
void main() {
  if (max(abs(vIn.x), abs(vIn.y)) < 0.96) discard;
  float s = length(vUv), a = s / R; vec3 d = normalize(vec3(s > 1e-4 ? vUv * (sin(a) / s) : vec2(0), cos(a)).xzy);
  color = out_(moon(vP, d, vUv, shade(vP, d)), 1.0);
}`];

// ---- things ----------------------------------------------------------------------

const LIGHT = `
uniform vec3 uUpward; uniform float uGround, uGlare;
vec3 lit(vec3 p, vec3 n, vec3 base, vec4 aux, float shadow) {
  vec3 v = -normalize(p), h = normalize(v + SUN); float s = max(0.0, dot(n, SUN));
  float under = 0.5 - 0.5 * dot(n, uUpward);
  vec3 c = base * s * shadow * 1.5 * uGlare;
  c += base * (vec3(0.020, 0.024, 0.034) + uGround * vec3(0.12, 0.115, 0.105) * under * under); // light off the ground
  c += pow(1.0 - max(0.0, dot(n, v)), 3.0) * vec3(0.010, 0.013, 0.02);
  float g = aux.x; c += s * shadow * g * pow(max(0.0, dot(n, h)), mix(12.0, 90.0, g)) * 0.9;
  if (aux.y > 0.5) {
    // The visor: gold, and in it the black sky, the bright ground and the Sun.
    vec3 r = reflect(-v, n); float low = -dot(r, uUpward);
    vec3 sky = mix(vec3(0.004, 0.005, 0.009), vec3(0.42, 0.41, 0.39) * uGround, smoothstep(-0.04, 0.10, low));
    sky += vec3(14.0) * smoothstep(0.9965, 0.9985, dot(r, SUN)) * shadow + vec3(0.5) * pow(max(0.0, dot(r, SUN)), 40.0) * shadow;
    c = sky * mix(vec3(0.95, 0.66, 0.26), vec3(1.0), pow(1.0 - max(0.0, dot(n, v)), 4.0)) + vec3(0.016, 0.010, 0.004);
  }
  return c + base * aux.z * 3.0;
}
`;

const BODY = `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal; layout(location = 2) in vec4 aColor; layout(location = 3) in vec4 aAux;
layout(location = 4) in uvec4 aBone; layout(location = 5) in vec4 aWeight;
uniform mat4 uBones[${BONES}]; uniform vec3 uAt;
mat4 bone() { return uBones[aBone.x] * aWeight.x + uBones[aBone.y] * aWeight.y + uBones[aBone.z] * aWeight.z + uBones[aBone.w] * aWeight.w; }
`;
const THING = `${HEAD}${OUT}${SHADOW}${LIGHT}
in vec3 vP, vN; in vec4 vC, vAux; uniform float uLamp;
void main() {
  vec3 n = normalize(vN); vec4 aux = vAux; aux.z *= uLamp;
  color = out_(lit(vP, n, vC.rgb * vC.rgb, aux, shade(vP, n)), 1.0);
}`;
const suit = [`${HEAD}${BODY}
uniform mat4 uProj, uTurn; out vec3 vP, vN; out vec4 vC, vAux;
void main() { mat4 m = bone(); vP = (m * vec4(aPos, 1.0)).xyz + uAt; vN = mat3(m) * aNormal; vC = aColor; vAux = aAux; gl_Position = uProj * vec4(mat3(uTurn) * vP, 1.0); }`, THING];
const suitDark = [`${HEAD}${BODY}
uniform mat4 uShadeAt; void main() { gl_Position = uShadeAt * vec4((bone() * vec4(aPos, 1.0)).xyz + uAt, 1.0); }`, `${HEAD}void main() {}`];

const STILL = `
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal; layout(location = 2) in vec4 aColor; layout(location = 3) in vec4 aAux;
layout(location = 6) in vec4 aPlace; layout(location = 7) in vec4 aTurn;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;
const still = [`${HEAD}${STILL}
uniform mat4 uProj, uTurn; uniform vec3 uEye; out vec3 vP, vN; out vec4 vC, vAux;
void main() { vP = aPlace.xyz - uEye + turn(aTurn, aPos * aPlace.w); vN = turn(aTurn, aNormal); vC = aColor; vAux = aAux; gl_Position = uProj * vec4(mat3(uTurn) * vP, 1.0); }`, THING];

const CLOTH = `
layout(location = 0) in vec2 aAt; uniform mat4 uPole; uniform float uSwing, uTime, uWide, uHigh;
vec3 cloth(vec2 a) {
  float w = a.x, s = uSwing;
  float z = 0.045 * w * sin(w * 7.0 + a.y * 2.6) + 0.02 * w * sin(w * 15.0 - a.y * 5.0) + s * w * w * 0.34 + s * w * 0.07 * sin(w * 9.0 + uTime * 5.0);
  return vec3((w - 0.03 * w * abs(s)) * uWide, (a.y - 0.5) * uHigh - 0.02 * w * w, z);
}
`;
const flag = [`${HEAD}${CLOTH}
uniform mat4 uProj, uTurn; out vec3 vP, vN; out vec2 vUv;
void main() {
  vec3 p = cloth(aAt), u = cloth(aAt + vec2(0.02, 0)) - p, v = cloth(aAt + vec2(0, 0.02)) - p;
  vP = (uPole * vec4(p, 1.0)).xyz; vN = mat3(uPole) * normalize(cross(u, v)); vUv = aAt; gl_Position = uProj * vec4(mat3(uTurn) * vP, 1.0);
}`, `${HEAD}${OUT}${SHADOW}${LIGHT}
in vec3 vP, vN; in vec2 vUv; uniform sampler2D uCloth; uniform float uMirror;
void main() {
  // The words read the right way round from both sides.
  bool front = !gl_FrontFacing; vec3 n = normalize(vN) * (front ? 1.0 : -1.0);
  vec2 uv = vec2((front ? vUv.x : 1.0 - vUv.x), 1.0 - vUv.y);
  vec3 c = texture(uCloth, uv).rgb; c *= c;
  // Tested a little toward the Sun, past its own folds.
  float sh = shade(vP + SUN * 0.16, n); vec3 l = lit(vP, n, c, vec4(0.05, 0, 0, 0), sh);
  l += c * max(0.0, -dot(n, SUN)) * 0.55 * sh * uGlare; // thin enough for the Sun to come through
  color = out_(l + c * 0.02, 1.0);
}`];
const flagDark = [`${HEAD}${CLOTH}
uniform mat4 uShadeAt; void main() { gl_Position = uShadeAt * vec4((uPole * vec4(cloth(aAt), 1.0)).xyz, 1.0); }`, `${HEAD}void main() {}`];

// ---- marks on the ground and lines in the dark -------------------------------------

const blade = [`${HEAD}
layout(location = 0) in vec4 aAt; uniform mat4 uProj, uTurn; uniform vec3 uEye; out float vK;
void main() { vec3 p = aAt.xyz - uEye; vK = aAt.w * (1.0 - smoothstep(150.0, 260.0, length(p))); gl_Position = uProj * vec4(mat3(uTurn) * p, 1.0); }`, `${HEAD}
in float vK; out vec4 color; void main() { color = vec4(0.004, 0.005, 0.008, 0.93 * smoothstep(0.0, 0.4, vK)); }`];

const print = [`${HEAD}
layout(location = 0) in vec2 aAt; layout(location = 1) in vec4 aPlace; layout(location = 2) in vec4 aAhead;
uniform mat4 uProj, uTurn; uniform vec3 uEye; out vec2 vAt; out float vK;
void main() {
  vec3 n = normalize(aPlace.xyz), x = normalize(cross(aAhead.xyz, n)), z = cross(n, x);
  vAt = aAt; vK = aPlace.w; vec3 p = aPlace.xyz - uEye + (x * aAt.x * 0.115 + z * aAt.y * 0.215);
  gl_Position = uProj * vec4(mat3(uTurn) * p, 1.0);
}`, `${HEAD}
in vec2 vAt; in float vK; out vec4 color;
void main() {
  vec2 p = vAt; float w = mix(0.82, 0.62, (1.0 - smoothstep(-0.5, 0.3, p.y))) ; float d = length(vec2(p.x / w, max(0.0, abs(p.y) - 0.45) / 0.5));
  if (d > 1.0 || vK <= 0.0) discard;
  float bar = smoothstep(-0.2, 0.2, sin(p.y * 24.0)); color = vec4(vec3(0.02), vK * (0.38 + 0.34 * bar) * (1.0 - smoothstep(0.8, 1.0, d)));
}`];

/** A thin ring on the ground where the boots come down next. */
const mark = [`${HEAD}
uniform mat4 uProj, uTurn; uniform vec3 uAt, uSide, uOver; uniform float uSize; out vec2 vAt;
void main() { vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0; gl_Position = uProj * vec4(mat3(uTurn) * (uAt + (uSide * vAt.x + uOver * vAt.y) * uSize), 1.0); }`, `${HEAD}
in vec2 vAt; out vec4 color; uniform float uSize, uGlow, uInner; uniform vec3 uTint;
void main() {
  float d = length(vAt) * uSize, w = fwidth(d) + 0.012;
  float a = 1.0 - smoothstep(0.0, w * 1.6, abs(d - uSize * 0.92)), b = 1.0 - smoothstep(0.0, w * 1.6, abs(d - uInner));
  color = vec4(uTint * (a + 0.55 * b) * uGlow, 1.0);
}`];

/** uKind 0: the edge of a shell of equal pull about the Moon, as the eye sees it: a circle around the way to its middle. 1: the line down to the ground. */
const line = [`${HEAD}
layout(location = 0) in vec2 aAt; uniform mat4 uProj, uTurn; uniform vec3 uEye, uA, uB, uFrom, uTo; uniform vec2 uPx;
uniform float uWidth; uniform int uKind; out float vT, vS;
void main() {
  vec3 p, q; float t = aAt.x;
  if (uKind == 0) { float a = t * 6.2831853, e = 0.004; p = uFrom + uA * cos(a) + uB * sin(a); q = uFrom + uA * cos(a + e) + uB * sin(a + e); }
  else { p = mix(uFrom, uTo, t); q = mix(uFrom, uTo, t + 0.001); }
  vec4 c = uProj * vec4(mat3(uTurn) * p, 1.0), d = uProj * vec4(mat3(uTurn) * q, 1.0);
  vec2 along = d.xy / max(d.w, 0.01) - c.xy / max(c.w, 0.01); along = normalize(along / uPx + 1e-7);
  c.xy += vec2(-along.y, along.x) * aAt.y * uWidth * uPx * c.w; c.z = c.w * 0.99;
  vT = t; vS = aAt.y; gl_Position = c;
}`, `${HEAD}
in float vT, vS; out vec4 color; uniform vec3 uTint; uniform float uGlow, uDraw, uDash; uniform int uKind;
void main() {
  float a = 1.0 - vS * vS;
  if (uKind == 0) a *= 1.0 - smoothstep(uDraw - 0.08, uDraw, vT * 0.92);
  else a *= step(vT, uDraw) * smoothstep(0.45, 0.55, abs(fract(vT * uDash) - 0.5) * 2.0);
  color = vec4(uTint * a * uGlow, 1.0);
}`];

const column = [`${HEAD}
layout(location = 0) in vec2 aAt; uniform mat4 uProj, uTurn; uniform vec3 uAt, uA, uB, uUpward; uniform float uRadius, uTall; out float vH; out vec3 vN, vP;
void main() { vec3 n = uA * cos(aAt.x) + uB * sin(aAt.x); vH = aAt.y; vN = n; vP = uAt + n * uRadius + uUpward * aAt.y * uTall; gl_Position = uProj * vec4(mat3(uTurn) * vP, 1.0); }`, `${HEAD}${OUT}
in float vH; in vec3 vN, vP; uniform float uGlow, uFill;
void main() {
  vec3 v = normalize(vP); float edge = 1.0 - abs(dot(normalize(vN), v)), k = pow(1.0 - vH, 3.0) * (0.25 + 0.75 * edge * edge);
  k += uFill * (1.0 - smoothstep(0.0, 0.03, abs(vH - uFill * 0.12))) * 0.8;
  color = vec4(vec3(1.0, 0.76, 0.42) * k * uGlow * 0.17 * (1.0 - exp(-length(vP) * 0.09)) + grain() / 255.0, 1.0);
}`];

const specks = [`${HEAD}
layout(location = 0) in vec4 aAt; uniform mat4 uProj, uTurn; uniform vec3 uFrom; uniform float uDot, uLens2; out float vK, vClod;
void main() {
  vec3 p = aAt.xyz - uFrom; gl_Position = uProj * vec4(mat3(uTurn) * p, 1.0);
  vClod = step(1.0, aAt.w);
  float s = uDot * uLens2 * mix(1.0, 4.0 + 7.0 * fract(aAt.w * 61.0), vClod) / max(0.3, length(p)); gl_PointSize = clamp(s, 1.0, 64.0); vK = (aAt.w - vClod) * min(1.0, s);
}`, `${HEAD}
in float vK, vClod; out vec4 color; uniform vec3 uTint; uniform float uSolid;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0; float k = max(0.0, 1.0 - dot(p, p)) * vK;
  // A handful of soil shows its shaded side below, so that it stands out from the bright ground too.
  vec3 soil = uTint * mix(vec3(0.74, 0.7, 0.63), vec3(0.33, 0.3, 0.26), smoothstep(-0.7, 0.6, p.y));
  color = vec4(mix(uTint, soil, vClod) * mix(k, 1.0, uSolid), mix(1.0, k, uSolid));
}`];

/** Motes that pass: a dot that is drawn out along uA, the way it moves while the eye holds one picture. */
const streaks = [`${HEAD}
layout(location = 0) in vec2 aAt; layout(location = 1) in vec4 aMote; uniform mat4 uProj, uTurn; uniform vec3 uFrom, uA; uniform vec2 uPx;
uniform float uDot, uLens2; out vec2 vAt; out float vK, vLong;
void main() {
  vec3 p = aMote.xyz - uFrom;
  vec4 c = uProj * vec4(mat3(uTurn) * p, 1.0), d = uProj * vec4(mat3(uTurn) * (p + uA), 1.0);
  float s = uDot * uLens2 / max(1.0, length(p)), half_ = clamp(s, 1.0, 5.0) * 0.5;
  // An end behind the eye is drawn in to just before it.
  if (c.w < 0.5 && d.w > 0.5) c = mix(c, d, (0.5 - c.w) / (d.w - c.w));
  if (d.w < 0.5 && c.w > 0.5) d = mix(d, c, (0.5 - d.w) / (c.w - d.w));
  vec2 way = (d.xy / d.w - c.xy / c.w) / uPx; float l = length(way); way = l > 0.01 ? way / l : vec2(1.0, 0.0);
  vec4 e = aAt.y < 0.0 ? c : d;
  e.xy += (way * aAt.y + vec2(-way.y, way.x) * aAt.x) * half_ * uPx * e.w;
  vAt = aAt; vLong = l / half_; vK = aMote.w * min(1.0, s) / (1.0 + 0.012 * vLong);
  gl_Position = c.w < 0.49 || d.w < 0.49 ? vec4(2.0, 2.0, 2.0, 1.0) : e;
}`, `${HEAD}
in vec2 vAt; in float vK, vLong; out vec4 color; uniform vec3 uTint; uniform float uGlow;
void main() {
  float end = max(0.0, (abs(vAt.y) - 1.0) * (1.0 + vLong * 0.5) + 1.0), k = max(0.0, 1.0 - vAt.x * vAt.x - end * end);
  color = vec4(uTint * k * vK * uGlow, 1.0);
}`];

export const SHADERS = { streaks, band, stars, planet, sun, bake, globe, land, suit, suitDark, still, flag, flagDark, blade, print, mark, line, column, specks };
