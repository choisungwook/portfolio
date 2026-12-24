// Every shader. `AIR` is shared: the light, the sky, the haze and the sea of cloud, so that
// whatever is drawn stands in the same weather.

import { GRID } from './mountain.js';

export const LIGHTS = 10;
export const BONES = 16;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
precision highp sampler2DArrayShadow;
`;

const MAP = `
uniform sampler2D uHeights, uGround, uFar;
const vec2 MAP0 = vec2(${GRID.x0.toFixed(1)}, ${GRID.s0.toFixed(1)});
const vec2 MAPN = vec2(${GRID.nx.toFixed(1)}, ${GRID.ns.toFixed(1)});
const float CELL = ${GRID.cell.toFixed(1)};
vec2 mapAt(vec2 xz) { return (vec2(xz.x, -xz.y) - MAP0) / CELL; }
`;

const AIR = `
uniform vec3 uEye, uSun, uSunCol, uZenith, uHorizon, uGlow, uAmbUp, uAmbDn;
uniform vec4 uCloud;            // top, thickness, density, lightness
uniform float uTime, uHaze, uNight, uMist;
uniform sampler2D uNoise;       // gradient xy, cloudy, white
uniform sampler3D uPuff;

vec3 skyColor(vec3 rd) {
  float h = max(rd.y, 0.);
  float c = max(dot(rd, uSun), 0.) * smoothstep(-.35, .02, rd.y);
  vec3 col = mix(uHorizon, uZenith, 1. - exp(-h * 5.2));
  float low = exp(-h * 3.);
  col += uGlow * (pow(c, 6.) * .12 * (.25 + .75 * low) + pow(c, 40.) * .42 + pow(c, 400.) * 1.2);
  return col;
}
/** Haze takes on the colour of the sky behind it. */
vec3 hazeColor(vec3 rd) { return skyColor(rd) * .96; }

vec3 cloudColor(vec3 rd, float lit) {
  float c = max(dot(rd, uSun), 0.);
  vec3 sun = uSunCol * (.33 + .10 * pow(c, 4.) + .30 * pow(c, 24.));
  return uAmbUp * mix(.50, .95, lit) * uCloud.w + sun * mix(.05, 1., lit);
}

/** What lies between the eye and p: haze, and the part of the way that runs through cloud. */
vec3 throughAir(vec3 col, vec3 p) {
  vec3 v = p - uEye;
  float dist = length(v);
  vec3 rd = v / dist;
  float wave = (texture(uNoise, p.xz * .0016 + uTime * .0006).b - .5) * 60.
             + (texture(uNoise, p.xz * .0061 - uTime * .0011).b - .5) * 26.;
  float top = uCloud.x + wave * smoothstep(60., 260., dist), bot = uCloud.x - uCloud.y + wave * .8;
  float lo = min(uEye.y, p.y), hi = max(uEye.y, p.y);
  float part = clamp((min(hi, top) - max(lo, bot)) / max(hi - lo, .5), 0., 1.);
  float t = dist * part * uCloud.z;
  float cloud = (1. - exp(-t * .013 * smoothstep(0., 70., t))) * smoothstep(.02, .75, uCloud.z) * smoothstep(0., .22, part);
  float mist = 1. - exp(-dist * uMist);
  float haze = 1. - exp(-dist * uHaze * mix(1., .55, smoothstep(0., 700., hi)));
  col = mix(col, hazeColor(rd), haze);
  col = mix(col, cloudColor(rd, .5), mist);
  // Where the way enters the cloud decides how that patch of it is lit.
  float lit = .6;
  if (uEye.y > top && rd.y < 0.) {
    vec3 q = uEye + rd * (uEye.y - uCloud.x) / -rd.y;
    lit = clamp(texture(uPuff, q * vec3(.00105, 0., .00105) + vec3(uTime * .0011, .6, uTime * .0004)).r * .9
              + texture(uPuff, q * vec3(.0046, 0., .0046)).r * .5 - .15, .1, 1.);
  }
  return mix(col, cloudColor(rd, lit), cloud);
}
`;

const LIT = `
uniform sampler2DArrayShadow uShadow;
uniform mat4 uShadowMat[2];
uniform vec4 uLight[${LIGHTS}];
uniform float uShade;

float pcf(vec3 q, float layer, float r) {
  float s = 0.;
  for (int i = 0; i < 9; i++) {
    vec2 o = vec2(float(i % 3) - 1., float(i / 3) - 1.) * r;
    s += texture(uShadow, vec4(q.xy + o, layer, q.z));
  }
  return s / 9.;
}
float shadow(vec3 p, vec3 n) {
  if (uShade <= 0.) return 1.;
  vec3 a = (uShadowMat[0] * vec4(p + n * .03, 1.)).xyz * .5 + .5;
  float e = max(abs(a.x - .5), abs(a.y - .5));
  float s = 1.;
  vec3 b = (uShadowMat[1] * vec4(p + n * .25, 1.)).xyz * .5 + .5;
  float f = max(abs(b.x - .5), abs(b.y - .5));
  if (f < .495 && b.z < 1.) s = mix(pcf(b - vec3(0., 0., .0006), 1., .0006), 1., smoothstep(.42, .495, f));
  if (e < .495 && a.z < 1.) s = min(mix(pcf(a - vec3(0., 0., .0004), 0., .0007), 1., smoothstep(.44, .495, e)), mix(1., s, smoothstep(.3, .49, e)));
  return mix(1., s, uShade);
}
/** Lanterns and lit windows. */
vec3 lamps(vec3 p, vec3 n) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < ${LIGHTS}; i++) {
    vec3 v = uLight[i].xyz - p;
    float q = dot(v, v);
    sum += uLight[i].w * max(dot(n, v) / sqrt(q + .01) * .8 + .2, 0.) / (1. + q * .11) * exp(-q * .0016);
  }
  return sum * vec3(1.9, .92, .36);
}
`;

// Is the sun behind the mountain, seen from here? Worked out for the whole map now and then.
const OPEN = `
uniform sampler2D uOpen;
float farShade(vec3 p) { return texture(uOpen, (mapAt(p.xz) + .5) / MAPN).r; }
`;
export const openFS = `${HEAD}${MAP}
in vec2 vUV;
uniform vec3 uSun;
out vec4 oCol;
float ground(vec2 xz) { return texture(uFar, (mapAt(xz) + .5) / MAPN).r; }
void main() {
  vec2 at = MAP0 + (vUV * MAPN - .5) * CELL;
  vec3 p = vec3(at.x, 0., -at.y);
  p.y = ground(p.xz) + 1.;
  float open = uSun.y < -.03 ? 0. : 1., t = 10.;
  for (int i = 0; i < 34; i++) {
    vec3 q = p + uSun * t;
    open = min(open, (q.y - ground(q.xz) + 2.) / t * 18.);
    if (open <= 0.) break;
    t *= 1.15;
  }
  oCol = vec4(smoothstep(0., 1., open));
}`;

// ---- the ground ------------------------------------------------------------

export const terrainVS = `${HEAD}${MAP}
layout(location=0) in vec2 aAt;
uniform mat4 uViewProj;
uniform vec3 uEye;
uniform vec4 uLevel;            // origin xz, cell, half extent in cells
out vec3 vPos;

float heightAt(vec2 xz) {
  vec2 f = clamp(mapAt(xz), vec2(1.), MAPN - 2.001), i = floor(f), t = f - i;
  vec2 u = 1. - t;
  vec4 a = vec4(u.x * u.x * u.x, 3. * t.x * t.x * t.x - 6. * t.x * t.x + 4., 0., t.x * t.x * t.x) / 6.;
  vec4 b = vec4(u.y * u.y * u.y, 3. * t.y * t.y * t.y - 6. * t.y * t.y + 4., 0., t.y * t.y * t.y) / 6.;
  a.z = 1. - a.x - a.y - a.w;
  b.z = 1. - b.x - b.y - b.w;
  float h = 0.;
  ivec2 o = ivec2(i) - 1;
  for (int j = 0; j < 4; j++) {
    vec4 r = vec4(texelFetch(uHeights, o + ivec2(0, j), 0).r, texelFetch(uHeights, o + ivec2(1, j), 0).r,
                  texelFetch(uHeights, o + ivec2(2, j), 0).r, texelFetch(uHeights, o + ivec2(3, j), 0).r);
    h += b[j] * dot(a, r);
  }
  return h;
}
void main() {
  vec2 far = abs(uLevel.xy + aAt * uLevel.z - uEye.xz) / (uLevel.z * uLevel.w);
  float k = smoothstep(.72, .93, max(far.x, far.y));   // slide onto the next, coarser grid
  vec2 at = aAt - mod(aAt, 2.) * k;
  vec2 xz = uLevel.xy + at * uLevel.z;
  vPos = vec3(xz.x, heightAt(xz), xz.y);
  gl_Position = uViewProj * vec4(vPos, 1.);
}`;

export const terrainFS = `${HEAD}${MAP}${AIR}${LIT}${OPEN}
in vec3 vPos;
out vec4 oCol;
uniform sampler2D uTrack;
uniform vec4 uTrackAt;          // centre xz, size, on

vec4 ground(vec2 xz) {          // cubic, from four linear reads
  vec2 f = mapAt(xz), i = floor(f), t = f - i, u = 1. - t;
  vec2 w0 = u * u * u / 6., w1 = (3. * t * t * t - 6. * t * t + 4.) / 6., w3 = t * t * t / 6., w2 = 1. - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - .5 + w1 / g0) / MAPN, b = (i + 1.5 + w3 / g1) / MAPN;
  return (texture(uGround, vec2(a.x, a.y)) * g0.x + texture(uGround, vec2(b.x, a.y)) * g1.x) * g0.y
       + (texture(uGround, vec2(a.x, b.y)) * g0.x + texture(uGround, vec2(b.x, b.y)) * g1.x) * g1.y;
}
vec2 bump(vec2 uv) { return texture(uNoise, uv).rg * 2. - 1.; }

void main() {
  vec3 v = uEye - vPos;
  float dist = length(v);
  v /= dist;
  vec4 g = ground(vPos.xz);
  vec3 n = normalize(vec3(g.x, 1., g.y));
  float near = exp(-dist * .02), mid = exp(-dist * .004);

  // Rock wherever snow would not stay.
  float patchy = texture(uNoise, vPos.xz * .011).b * .6 + texture(uNoise, vPos.xz * .047).b * .4 - .5;
  float rock = smoothstep(.765, .70, n.y + patchy * .42) * g.w;
  // On a wall the noise is read from the side it faces, or it would be drawn out into lines.
  vec2 wall = abs(n.x) > abs(n.z) ? vPos.zy : vPos.xy;
  vec3 col, sun = uSunCol;
  vec3 m = n;
  if (rock > .001) {
    vec2 b = bump(wall * .021) * .9 + bump(wall * .083) * .8 * mid + bump(wall * vec2(.3, .42)) * .6 * near;
    vec3 side = abs(n.x) > abs(n.z) ? vec3(0., b.y, b.x) : vec3(b.x, b.y, 0.);
    m = normalize(n + side * 1.25 * rock);
    rock *= smoothstep(.80, .66, m.y);                  // ledges keep their snow
  }
  float slab = texture(uNoise, vec2(vPos.y * .013 + wall.x * .002, wall.x * .0016)).b;
  float grit = texture(uNoise, wall * .09).b;
  vec3 stone = mix(vec3(.040, .041, .047), vec3(.108, .103, .101), smoothstep(.25, .75, slab * .6 + grit * .5));
  stone *= .72 + .5 * texture(uNoise, wall * .37).b;

  // Snow: long wind ripples, a fine crust close by, and what the board has cut.
  vec2 wind = bump(vec2(vPos.x * .045 + vPos.z * .012, vPos.z * .017)) * .17
            + bump(vPos.xz * .0085) * .15
            + bump(vPos.xz * vec2(.21, .12)) * .16 * mid
            + bump(vPos.xz * .9) * .17 * near;
  float cut = 0.;
  if (uTrackAt.w > 0.) {
    vec2 q = (vPos.xz - uTrackAt.xy) / uTrackAt.z + .5;
    if (all(greaterThan(q, vec2(.002))) && all(lessThan(q, vec2(.998)))) {
      float e = 1. / 1024.;
      cut = 1. - texture(uTrack, q).r;
      vec2 d = vec2(texture(uTrack, q + vec2(e, 0.)).r - texture(uTrack, q - vec2(e, 0.)).r,
                    texture(uTrack, q + vec2(0., e)).r - texture(uTrack, q - vec2(0., e)).r);
      wind -= d * 1.5;
    }
  }
  vec3 s = normalize(n + vec3(wind.x, 0., wind.y) * (1. - .5 * rock));

  float lit = farShade(vPos) * shadow(vPos, n);
  float dRock = max(dot(m, uSun), 0.);
  float dSnow = max((dot(s, uSun) + .12) / 1.12, 0.);
  float open = g.z * (1. - cut * .3);
  // What is left of the light comes from where the sun is, or was.
  vec3 west = normalize(vec3(uSun.x, .3, uSun.z));
  vec3 sky = (mix(uAmbDn, uAmbUp, s.y * .5 + .5) + uGlow * max(dot(s, west), 0.) * .10) * open;

  vec3 snow = vec3(.86, .89, .94);
  vec3 h = normalize(uSun + v);
  float gloss = pow(max(dot(s, h), 0.), 26.) * .35;
  float graze = pow(1. - max(dot(s, v), 0.), 4.);
  vec3 white = snow * (sun * (dSnow * .92 + gloss * dSnow) * lit + sky);
  white += sun * lit * graze * pow(max(dot(-v, uSun), 0.), 3.) * .22;   // light that comes through a crest
  // Glitter: a few grains happen to face the sun, and others as you move.
  if (dist < 60.) {
    vec2 c = vPos.xz * 95.;
    vec4 w = texture(uNoise, (floor(c) + .5) / 512.);
    vec3 f = normalize(vec3(w.a - .5, .55, fract(w.a * 57.) - .5));
    float spark = pow(max(dot(f, h), 0.), 260.) * smoothstep(clamp(dist * .1, .1, .48), .0, length(fract(c) - .5));
    white += sun * lit * spark * 11. * exp(-dist * .07);
  }
  vec3 bare = stone * (sun * dRock * lit + mix(uAmbDn, uAmbUp, m.y * .5 + .5) * g.z * .95);
  bare += stone * sun * lit * pow(max(dot(m, h), 0.), 18.) * .5;
  col = mix(white, bare, rock);
  if (uNight > .02) col += mix(snow * .62, stone, rock) * lamps(vPos, n) * uNight;
  oCol = vec4(throughAir(col, vPos), 1.);
}`;

/** The mountains round about: a ring of ridges that stand out of the cloud. */
export const ringVS = `${HEAD}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
uniform mat4 uViewProj;
uniform vec3 uShift;
out vec3 vPos, vNor;
void main() {
  vPos = aPos + uShift;
  vNor = aNor;
  gl_Position = uViewProj * vec4(vPos, 1.);
}`;
export const ringFS = `${HEAD}${AIR}
in vec3 vPos, vNor;
out vec4 oCol;
void main() {
  vec3 n = normalize(vNor);
  float b = texture(uNoise, vPos.xz * .0011).b + texture(uNoise, vPos.xz * .0043 + vPos.y * .002).b * .6;
  n = normalize(n + vec3(texture(uNoise, vPos.xz * .0008).rg - .5, 0.).xzy * 1.1);
  float rock = smoothstep(.80, .60, n.y + (b - .8) * .5);
  vec3 a = mix(vec3(.84, .88, .94), vec3(.11, .105, .11), rock);
  vec3 col = a * (uSunCol * max(dot(n, uSun), 0.) + mix(uAmbDn, uAmbUp, n.y * .5 + .5));
  oCol = vec4(throughAir(col, vPos), 1.);
}`;

// ---- things ----------------------------------------------------------------

const thingVS = (skinned) => `${HEAD}${skinned ? '' : MAP}
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNor;
layout(location=2) in vec4 aCol;
layout(location=3) in vec4 aAux;     // snow on top, sway, gloss, light let through
${skinned ? 'layout(location=4) in uvec4 aBone; layout(location=5) in vec4 aWeight; uniform mat4 uBones[' + BONES + '];' : 'layout(location=6) in vec4 iAt; layout(location=7) in vec4 iTurn; layout(location=8) in vec4 iTint;'}
uniform mat4 uViewProj;
uniform float uTime;
uniform vec3 uSun;
out vec3 vPos, vNor;
out vec4 vCol, vAux;
out float vOpen;
vec3 turn(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
${skinned ? '' : OPEN}
void main() {
${skinned ? `
  mat4 m = uBones[aBone.x] * aWeight.x + uBones[aBone.y] * aWeight.y + uBones[aBone.z] * aWeight.z + uBones[aBone.w] * aWeight.w;
  vPos = (m * vec4(aPos, 1.)).xyz;
  vNor = mat3(m) * aNor.xyz;
  vCol = aCol;
  vOpen = 1.;` : `
  vec3 p = aPos * iAt.w;
  float sway = aAux.y * aAux.y * 1.4;
  p.xz += sway * vec2(sin(uTime * 1.7 + iAt.x + aPos.y * 3.), cos(uTime * 1.3 + iAt.z + aPos.x * 4.)) * .12;
  vPos = turn(iTurn, p) + iAt.xyz;
  vNor = turn(iTurn, aNor.xyz);
  vCol = vec4(aCol.rgb * iTint.rgb, aCol.a);
  vOpen = farShade(vec3(iAt.x, vPos.y + 1., iAt.z));`}
  vAux = aAux;
  gl_Position = uViewProj * vec4(vPos, 1.);
}`;
export const thingsVS = thingVS(false);
export const skinVS = thingVS(true);

export const thingFS = `${HEAD}${AIR}${LIT}
in vec3 vPos, vNor;
in vec4 vCol, vAux;
in float vOpen;
out vec4 oCol;
void main() {
  vec3 n = normalize(vNor);
  if (!gl_FrontFacing) n = -n;
  vec3 v = uEye - vPos;
  float dist = length(v);
  v /= dist;
  vec3 base = vCol.rgb * vCol.rgb;     // painted in sRGB, near enough
  vec2 wall = abs(n.x) > abs(n.z) ? vPos.zy : vPos.xy;
  float cap = 0.;
  if (vAux.x > .01) {
    float grain = texture(uNoise, wall * .31).b * .6 + texture(uNoise, vPos.xz * .9).b * .4;
    n = normalize(n + vec3(texture(uNoise, wall * .47).rg * 2. - 1., 0.).xzy * .5);
    base *= .6 + .8 * grain;
    cap = smoothstep(.98 - vAux.x * .62, 1.08 - vAux.x * .62, n.y + (grain - .5) * .5);
    base = mix(base, vec3(.84, .88, .94), cap);
  }
  float lit = vOpen * shadow(vPos, n);
  float d = dot(n, uSun);
  float wrap = max((d + .18) / 1.18, 0.);
  float through = vAux.w * max(-d, 0.) * pow(max(dot(-v, uSun), 0.), 2.) * 1.2;
  vec3 col = base * (uSunCol * (wrap + through) * lit + mix(uAmbDn, uAmbUp, n.y * .5 + .5));
  vec3 h = normalize(uSun + v);
  col += uSunCol * lit * pow(max(dot(n, h), 0.), 8. + vAux.z * 90.) * vAux.z * .5;
  float rim = pow(1. - max(dot(n, v), 0.), 3.);
  col += (base * .7 + .05) * uSunCol * lit * rim * max(dot(-v, uSun), 0.) * .32;
  if (uNight > .02) col += base * lamps(vPos, n) * uNight;
  col += vCol.rgb * vCol.rgb * vCol.a * mix(.15, 5.5, uNight);
  oCol = vec4(throughAir(col, vPos), 1.);
}`;

export const depthFS = `${HEAD}
void main() {}`;
const depthVS = (skinned) => `${HEAD}
layout(location=0) in vec3 aPos;
layout(location=3) in vec4 aAux;
${skinned ? 'layout(location=4) in uvec4 aBone; layout(location=5) in vec4 aWeight; uniform mat4 uBones[' + BONES + '];' : 'layout(location=6) in vec4 iAt; layout(location=7) in vec4 iTurn;'}
uniform mat4 uViewProj;
vec3 turn(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = ${skinned
    ? '((uBones[aBone.x] * aWeight.x + uBones[aBone.y] * aWeight.y + uBones[aBone.z] * aWeight.z + uBones[aBone.w] * aWeight.w) * vec4(aPos, 1.)).xyz'
    : 'turn(iTurn, aPos * iAt.w) + iAt.xyz'};
  gl_Position = uViewProj * vec4(p, 1.);
}`;
export const thingsDepthVS = depthVS(false);
export const skinDepthVS = depthVS(true);

/** Cables: thin, and never thinner than a pixel. */
export const lineVS = `${HEAD}
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNext;    // the other way along, and which side
uniform mat4 uViewProj;
uniform vec2 uView;
uniform float uWide;
out vec3 vPos;
out float vThin;
void main() {
  vec4 a = uViewProj * vec4(aPos, 1.), b = uViewProj * vec4(aPos + aNext.xyz, 1.);
  // Worked out before the division, so that it also holds for an end behind the eye.
  vec2 d = normalize((b.xy * a.w - a.xy * b.w) * uView + 1e-6);
  float real = uWide * 1.2, seen = max(real, 1.1 * a.w / uView.y);
  vThin = clamp(real / seen, .12, 1.);
  a.xy += vec2(-d.y, d.x) * aNext.w * seen * vec2(uView.y / uView.x, 1.);
  vPos = aPos;
  gl_Position = a;
}`;
export const lineFS = `${HEAD}${AIR}
in vec3 vPos;
in float vThin;
out vec4 oCol;
void main() { oCol = vec4(throughAir(uAmbUp * .12 + uSunCol * .02, vPos), vThin); }`;

// ---- the sky ---------------------------------------------------------------

export const screenVS = `${HEAD}
out vec2 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = p;
  gl_Position = vec4(p * 2. - 1., 1., 1.);
}`;

export const skyFS = `${HEAD}${AIR}
in vec2 vUV;
out vec4 oCol;
uniform mat4 uCam;
uniform vec2 uLens, uShift;     // tan of the half angles, and how far the picture is slid

float puff(vec3 p) {
  p.xz = mat2(.83, .56, -.56, .83) * p.xz;
  float low = texture(uPuff, p * vec3(.00105, .0032, .00083) + vec3(uTime * .0011, 0., uTime * .0004)).r;
  p.xz = mat2(.6, .8, -.8, .6) * p.xz;
  float fine = texture(uPuff, p * vec3(.0041, .010, .0053) - vec3(uTime * .0017, 0., 0.)).r;
  return low * .74 + fine * .26;
}
/** The sea of cloud: solid below, torn on top. */
float thick(vec3 p) {
  float h = (p.y - (uCloud.x - uCloud.y)) / uCloud.y;   // 0 at the bottom, 1 at the top
  float shape = smoothstep(0., .16, h) * (1.28 - 1.18 * h);
  return clamp((shape - (1. - puff(p)) * 1.02) * 2.6, 0., 1.);
}

void main() {
  vec2 q = vUV * 2. - 1.;
  vec3 rd = normalize(mat3(uCam) * vec3((q - uShift) * uLens, -1.));
  vec3 col = skyColor(rd);

  if (rd.y > .0) {
    // High, thin streaks.
    vec2 c = rd.xz / (rd.y + .16);
    float a = texture(uNoise, c * vec2(.055, .16) + uTime * .0005).b;
    float b = texture(uNoise, c * vec2(.17, .36) - uTime * .0009).b;
    float streak = smoothstep(.5, .92, a * .72 + b * .42) * smoothstep(.015, .20, rd.y) * .42;
    float s = max(dot(rd, uSun), 0.);
    col = mix(col, uAmbUp * .75 + uSunCol * (.12 + .26 * pow(s, 6.)) + uGlow * .22, streak);
  }
  float left = 1.;

  if (uCloud.z > .01) {
    float top = uCloud.x + 20., bot = uCloud.x - uCloud.y;
    float t0 = 0., t1 = 0.;
    if (abs(rd.y) > 1e-4) {
      float a = (top - uEye.y) / rd.y, b = (bot - uEye.y) / rd.y;
      t0 = max(min(a, b), 0.);
      t1 = max(a, b);
    } else if (uEye.y < top && uEye.y > bot) t1 = 9000.;
    if (t1 > t0 && t0 < 15000.) {
      vec3 sum = vec3(0.);
      float grain = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))));
      float dt = clamp((t1 - t0) / 26., 9., 26. + t0 * .045);
      float t = t0 + dt * grain;
      for (int i = 0; i < 28; i++) {
        if (t > t1 || left < .02) break;
        vec3 p = uEye + rd * t;
        float d = thick(p);
        if (d > .004) {
          float shade = thick(p + uSun * 30. + vec3(0., 6., 0.));
          float h = (p.y - bot) / (top - bot);
          float lit = clamp(h * 1.5 - shade * .75 + .08, uEye.y < bot ? .42 : 0., 1.);
          float a = 1. - exp(-d * dt * .034 * uCloud.z);
          vec3 c = cloudColor(rd, lit);
          c = mix(c, hazeColor(rd), (1. - exp(-t * .00013)) * .6);
          sum += c * a * left;
          left *= 1. - a;
        }
        t += dt;
        dt *= 1.035;
      }
      // Past the last step it is all distance.
      if (rd.y < 0. && uEye.y > bot) { sum += mix(hazeColor(rd), cloudColor(rd, .8), .55) * left; left = 0.; }
      left = mix(1., left, smoothstep(.02, .75, uCloud.z));
      col = col * left + sum * smoothstep(.02, .75, uCloud.z);
    }
  }
  if (rd.y < 0. && uEye.y < uCloud.x) col = mix(col, hazeColor(rd), smoothstep(0., -.03, rd.y));
  float mist = exp(-900. * uMist);
  oCol = vec4(mix(cloudColor(rd, .5), col, mist), left * mist);
}`;
/** The sky above is soft and is drawn small; the sun and the stars are not. */
export const heavenFS = `${HEAD}${AIR}
in vec2 vUV;
out vec4 oCol;
uniform mat4 uCam;
uniform vec2 uLens, uShift;
uniform sampler2D uSky;
void main() {
  vec4 sky = texture(uSky, vUV);
  vec3 rd = normalize(mat3(uCam) * vec3((vUV * 2. - 1. - uShift) * uLens, -1.));
  vec3 col = sky.rgb + uSunCol * smoothstep(.99975, .9999, dot(rd, uSun)) * 9. * sky.a * step(-.02, uSun.y);
  if (uNight > .3 && rd.y > .02) {
    vec3 g = floor(rd * 230.);
    float r = fract(sin(dot(g, vec3(12.99, 78.23, 37.72))) * 43758.55);
    float on = step(.9968, r) * smoothstep(.5, .1, length(fract(rd * 230.) - .5));
    col += on * (uNight - .3) * smoothstep(.06, .4, rd.y) * (.6 + .4 * sin(uTime * 2. + r * 900.)) * 1.3 * sky.a;
  }
  oCol = vec4(col, 1.);
}`;

// ---- snow in the air, and on the ground ------------------------------------

export const flakeVS = `${HEAD}${AIR}
layout(location=0) in vec4 aSeed;
uniform mat4 uViewProj;
uniform vec3 uDrift;
uniform vec2 uView;
uniform float uBox;
out float vA;
out vec3 vCol;
void main() {
  vec3 p = aSeed.xyz * uBox + uDrift * (.7 + aSeed.w * .6);
  p += vec3(sin(uTime * .9 + aSeed.w * 60.), 0., cos(uTime * .7 + aSeed.w * 40.)) * .35;
  p = uEye + mod(p - uEye, uBox) - uBox * .5;
  gl_Position = uViewProj * vec4(p, 1.);
  float px = uView.y * .011 / gl_Position.w * (.6 + aSeed.w);
  gl_PointSize = clamp(px, 1.2, 9.);
  vec3 rd = normalize(p - uEye);
  vCol = uAmbUp * .9 + uSunCol * (.12 + 1.1 * pow(max(dot(rd, uSun), 0.), 8.)) + uNight * vec3(.10, .09, .08);
  float d = length(p - uEye);
  vA = min(px, 1.) * smoothstep(uBox * .5, uBox * .3, d) * smoothstep(.4, 1.6, d);
}`;
export const puffVS = `${HEAD}${AIR}
layout(location=0) in vec4 aAt;      // where, how wide
layout(location=1) in float aA;
uniform mat4 uViewProj;
uniform vec2 uView;
out float vA;
out vec3 vCol;
void main() {
  gl_Position = uViewProj * vec4(aAt.xyz, 1.);
  gl_PointSize = clamp(aAt.w * uView.y / gl_Position.w, 1., 260.);
  vec3 rd = normalize(aAt.xyz - uEye);
  vCol = uAmbUp * .95 + uSunCol * (.30 + .75 * pow(max(dot(rd, uSun), 0.), 4.));
  vA = aA * smoothstep(.3, 1.4, gl_Position.w);
}`;
export const dotFS = `${HEAD}
in float vA;
in vec3 vCol;
uniform float uAlpha;
out vec4 oCol;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  float a = smoothstep(1., .15, r) * vA * uAlpha;
  oCol = vec4(vCol * a, a);
}`;

/** What the board presses into the snow, seen from above. 1 is untouched. */
export const trackVS = `${HEAD}
layout(location=0) in vec4 aAt;      // xz, across, depth
uniform vec4 uTrackAt;
out vec2 vCut;
void main() {
  vCut = aAt.zw;
  gl_Position = vec4((aAt.xy - uTrackAt.xy) / uTrackAt.z * 2., 0., 1.);
}`;
export const trackFS = `${HEAD}
in vec2 vCut;
out vec4 oCol;
void main() {
  float a = abs(vCut.x);
  float d = smoothstep(1., .62, a) * (.72 + .28 * smoothstep(.0, .75, a));
  oCol = vec4(1. - d * vCut.y);
}`;

// ---- the picture -----------------------------------------------------------

export const downFS = `${HEAD}
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uCut;
out vec4 oCol;
void main() {
  vec3 c = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1) * 2. - 1., float(i >> 1) * 2. - 1.);
    vec3 a = min(texture(uTex, vUV + o * uTexel).rgb, vec3(24.));
    if (uCut > 0.) { float l = max(a.r, max(a.g, a.b)); a *= smoothstep(uCut * .55, uCut * 2.2, l) / (1. + l * .12); }
    c += a;
  }
  oCol = vec4(c * .25, 1.);
}`;
export const upFS = `${HEAD}
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uAlpha;
out vec4 oCol;
void main() {
  vec3 c = texture(uTex, vUV).rgb * 4.;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1) * 2. - 1., float(i >> 1) * 2. - 1.);
    c += texture(uTex, vUV + o * uTexel).rgb + texture(uTex, vUV + vec2(o.x + o.y, o.x - o.y) * uTexel).rgb * 2.;
  }
  oCol = vec4(c / 16. * uAlpha, 1.);
}`;
export const finalFS = `${HEAD}
in vec2 vUV;
uniform sampler2D uTex, uBloom;
uniform vec3 uSunAt;            // on the screen, and how much of it is seen
uniform float uExposure, uFade, uTime, uAspect;
out vec4 oCol;
vec3 film(vec3 x) {             // a soft shoulder, and colours that pale as they burn
  x = mat3(.842, .042, .042, .078, .878, .078, .080, .080, .880) * x;
  x = clamp((log2(max(x, 1e-6)) + 12.47393) / 16.5, 0., 1.);
  vec3 y = x * x, z = y * y;
  x = 15.5 * z * y - 40.14 * z * x + 31.96 * z - 6.868 * y * x + .4298 * y + .1191 * x - .00232;
  x = pow(max(x, 0.), vec3(1.16)) * 1.03;               // a little more bite
  float l = dot(x, vec3(.2126, .7152, .0722));
  x = l + (x - l) * 1.42;
  return mat3(1.197, -.053, -.053, -.098, 1.152, -.098, -.099, -.099, 1.151) * x;
}
void main() {
  vec3 c = texture(uTex, vUV).rgb;
  vec3 bloom = texture(uBloom, vUV).rgb;
  if (uSunAt.z > 0.) {          // rays: the glow, drawn out from the sun
    vec3 ray = vec3(0.);
    vec2 step_ = (uSunAt.xy - vUV) / 22.;
    vec2 at = vUV + step_ * fract(sin(dot(gl_FragCoord.xy, vec2(12.9, 78.2))) * 43758.5);
    float w = 1.;
    for (int i = 0; i < 20; i++) { ray += texture(uBloom, at).rgb * w; at += step_; w *= .93; }
    bloom += ray / 20. * uSunAt.z * .8;
  }
  c = (c + bloom * .11) * uExposure;
  vec2 q = (vUV - .5) * vec2(min(uAspect, 1.6), 1.);
  c *= 1. - dot(q, q) * .34;
  c = pow(max(film(c), 0.), vec3(2.2));
  c = mix(12.92 * c, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 200.;
  oCol = vec4(mix(c, vec3(.93, .95, .97), uFade), 1.);
}`;
