// Every surface in the city is shaded here. Nothing is a photograph: brick, asphalt,
// windows, clouds and water are all arithmetic plus one generated noise texture.
import { FACADE_GLSL } from './facade.js';
import T from '../design/tokens.json' with { type: 'json' };

// Values from the design tokens, written as GLSL.
const G = T.ground, X = T.materials, W = T.clothes, K = T.finish, E = K.exposure;
const fl = (n) => (Number.isInteger(n) ? `${n}.` : String(n)), vec = (c) => `vec3(${c.map(fl).join(', ')})`;
/** The colour for a random number v from 0 to 1, by the share of people who wear it. */
const shares = (v, list) => { let sum = 0; return list.map((w, i) => { sum += w.share; return i < list.length - 1 ? `${v} < ${fl(+sum.toFixed(3))} ? ${vec(w.color)} : ` : vec(w.color); }).join(''); };
const skin = (k) => `f0 = ${fl(X[k].reflect)}; rough = ${fl(X[k].rough)};`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArrayShadow;
`;

const LIGHT = `
uniform vec3 uEye, uSun, uSunCol; uniform float uNight, uTime, uFog; uniform vec3 uBounce;
uniform sampler2D uNoise, uEnv; uniform sampler2DArrayShadow uShadow; uniform mat4 uSM[3]; uniform float uTexel;
uniform vec4 uLamps[12]; uniform vec4 uBeam;
const float PI = 3.14159265;
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 lin(vec3 c){ return c * c * (c * .305 + .682) + c * .0125; }
vec3 env(vec3 d, float lod){ return textureLod(uEnv, vec2(atan(d.z, d.x) / (2. * PI) + .5, asin(clamp(d.y, -1., 1.)) / PI + .5), lod).rgb; }
float shadowAt(vec3 rel, vec3 n){
  for (int c = 0; c < 3; c++) {
    float k = c == 0 ? .012 : c == 1 ? .05 : .3;
    vec4 q = uSM[c] * vec4(rel + n * k * 1.6 + uSun * k, 1.);
    vec3 s = q.xyz * .5 + .5;
    if (min(s.x, s.y) < .01 || max(s.x, s.y) > .99 || s.z > 1.) continue;
    float a = 0., w = (c == 0 ? 3.4 : c == 1 ? 1.9 : 1.1) * uTexel, turn = 6.2832 * fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))); // a ring turned differently at every pixel reads as a soft edge
    for (int i = 0; i < 7; i++) { float g = turn + float(i) * 2.39996; a += texture(uShadow, vec4(s.xy + w * sqrt((float(i) + .5) / 7.) * vec2(cos(g), sin(g)), float(c), s.z)); }
    return a / 7.;
  }
  return 1.;
}
vec3 lampLight(vec3 rel, vec3 n){
  vec3 sum = vec3(0.);
  if (uNight < .02) return sum;
  for (int i = 0; i < 12; i++) {
    vec3 d = uLamps[i].xyz - rel; float l2 = dot(d, d), w = max(dot(n, d) / sqrt(l2), 0.) * .8 + .2;
    sum += vec3(1., .72, .42) * uLamps[i].w * w / (6. + l2);
  }
  float along = dot(rel, uBeam.xyz), off = length(rel - uBeam.xyz * along);
  if (along > .3) sum += vec3(1., .95, .85) * uBeam.w * smoothstep(along * .34 + .3, 0., off) / (1. + along * along * .05);
  return sum * uNight;
}
vec3 ambient(vec3 n){ // cool from the sky above, warm from the sunlit street and walls
  vec3 e = env(normalize(n + vec3(0., .12, 0.)), 5.5), cool = mix(vec3(1.05, 1., .92), vec3(.86, .99, 1.22), smoothstep(-.1, .9, n.y));
  return vec3(dot(e, vec3(.3, .59, .11))) * cool * .98 + uBounce * (max(.45 - n.y * .25, 0.) + .7 * max(-dot(n.xz, uSun.xz), 0.));
}
vec3 shade(vec3 base, vec3 n, vec3 rel, float occ, float sh){
  float l = max(dot(n, uSun), 0.);
  vec3 street = vec3(.2, .145, .095) * uNight * exp(-max(rel.y + uEye.y, 0.) * .11) * (.75 + .25 * n.y); // windows, signs and lamps out of reach
  return base * (uSunCol * l * sh + (ambient(n) + street) * occ + lampLight(rel, n));
}
vec3 cityEnv(vec3 r, vec3 p, float lod){
  vec3 e = env(r, lod);
  float ang = atan(r.z, r.x) * 9., lift = hash(vec2(floor(ang), floor(p.y / 40.)));
  float line = (.18 + .5 * lift) * clamp(1.1 - p.y / 90., 0., 1.);
  float wall = smoothstep(line + .02, line - .02, r.y);
  float grid = .7 + .3 * step(.45, fract(r.y * 38.)) * step(.4, fract(ang * 7.));
  vec3 brick = mix(vec3(.17, .12, .095), vec3(.22, .205, .18), hash(vec2(floor(ang), 3.))) * grid;
  vec3 a = ambient(vec3(0., .3, 0.)); e = mix(e, brick * (a * 1.3 + uSunCol * .12), wall);
  float tree = smoothstep(.46, .6, texture(uNoise, vec2(ang * .021, r.y * .33), lod * .7).a) * smoothstep(.8, .15, r.y); // the crowns along the street
  e = mix(e, vec3(.05, .055, .025) * (a + uSunCol * .1), tree * .85);
  return r.y < .02 ? mix(e, vec3(.07, .066, .06) * (a + uSunCol * .1 * smoothstep(-.1, -.5, r.y)), smoothstep(.02, -.1, r.y)) : e;
}
vec3 fogged(vec3 c, vec3 rel){
  float d = length(rel); vec3 v = rel / d;
  float h = uEye.y + rel.y * .5, f = 1. - exp(-pow(d * uFog, 1.15) * exp(-max(h, 0.) * .0012));
  vec3 air = env(normalize(vec3(v.x, .045, v.z)), 3.);
  air += uSunCol * (.1 * pow(max(dot(v, uSun), 0.), 4.) + .16 * pow(max(dot(v, uSun), 0.), 16.)); // haze glows towards the sun
  return mix(c, air, f);
}
/** Ground that has broken into plates: 0 in a crack, 1 on a plate. */
float plates(vec2 p){ vec2 c = floor(p); float a = 9., b = 9.; for (int i = 0; i < 9; i++) { vec2 g = c + vec2(i % 3 - 1, i / 3 - 1), d = g + .12 + .76 * vec2(hash(g), hash(g + 37.)) - p; float l = length(d); if (l < a) { b = a; a = l; } else b = min(b, l); } return b - a; }
/** Sun thrown back by the windows across the street: soft leaning panes of light on ground that is in shade. */
float thrown(vec3 p){
  float where = smoothstep(.43, .6, texture(uNoise, p.xz * .0123 + .37).a); if (where <= 0.) return 0.;
  vec2 q = vec2(p.x + p.z * .55 + p.y * .8, p.z - p.x * .42) / vec2(3.3, 5.2), i = floor(q), f = abs(fract(q) - .5);
  float pane = smoothstep(.4, .22, f.x) * smoothstep(.44, .2, f.y) * step(.42, hash(i)) * (.45 + .55 * hash(i + 5.));
  return where * pane * (.7 + .6 * texture(uNoise, p.xz * .21).a) * smoothstep(.12, .3, uSun.y) * (1. - uNight);
}
float id2(vec2 p){ return hash(floor(p / 160.)); }
/** Grain that is always about a pixel wide, whatever the distance: two sizes of it, one fading into the other. */
float grain(vec2 p, float dist){ float l = log2(dist * 1.1 + .5), i = floor(l); return mix(texture(uNoise, p * 1.3 * exp2(-i)).b, texture(uNoise, p.yx * .65 * exp2(-i)).b, l - i) - .5; }
/** Small stones standing out of a surface, lit from the side the sun is on. */
float stones(vec2 p, float f){ vec2 s = uSun.xz * .011; return (texture(uNoise, p * f).b - texture(uNoise, (p + s) * f).b); }
float fresnel(float c, float f0){ return f0 + (1. - f0) * pow(1. - clamp(c, 0., 1.), 5.); }
`;

const VERT_IO = `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNorm; layout(location=2) in float aMat; layout(location=3) in vec4 aCol; layout(location=4) in vec2 aUV;
layout(location=5) in vec4 iA; layout(location=6) in vec4 iB; layout(location=7) in vec4 iC; layout(location=8) in vec4 iTint; layout(location=9) in vec4 iExtra;
uniform mat4 uVP; uniform vec3 uEye; uniform float uTime; uniform int uKind; // 0 placed in the world, 1 relative to the eye, 2 walking people, 3 leaves
`;
const PLACE = `
vec3 limb(vec3 p, float bone, float pivot, float phase, float amp, float seed, inout vec3 n){
  float still = 1. - smoothstep(.06, .25, amp), hold = step(mix(.82, .45, still), fract(seed * 41.7));
  if (bone < .5) { // the head looks somewhere, the shoulders turn against the hips, and who stands leans on one leg
    float k = smoothstep(1.47, 1.55, p.y), a = k * ((fract(seed * 23.1) - .5) * 1.1 * mix(.4, 1., still)) + sin(phase) * .09 * amp * smoothstep(1., 1.35, p.y), c = cos(a), s = sin(a);
    p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c); n.xz = vec2(n.x * c - n.z * s, n.x * s + n.z * c);
    p.z -= k * hold * still * .03; p.x += still * (fract(seed * 9.3) - .5) * .09 * smoothstep(.0, .95, p.y) * smoothstep(1.75, 1.0, p.y); return p; }
  bool phone = bone > 4.5; if (phone) { bone = 3.; if (hold < .5) return vec3(0., 1.2, 0.); }
  float side = mod(bone, 2.) < .5 ? 1. : -1., arm = bone > 2.5 ? 1. : 0.;
  float a = sin(phase) * side * (arm > .5 ? -.42 : .5) * amp, c = cos(a), s = sin(a);
  vec3 q = p - vec3(0., pivot, 0.);
  if (arm > .5) { // elbows are never straight, and one hand may hold a phone
    float up = hold * step(bone, 3.5), e = mix(.22 + .3 * max(-a, 0.) + .16 * fract(seed * 5.9), 1.75, up), k = smoothstep(-.21, -.31, q.y), ce = cos(e * k), se = sin(e * k), y = q.y + .27;
    q.yz = vec2(y * ce - q.z * se - .27, y * se + q.z * ce); n.yz = vec2(n.y * ce - n.z * se, n.y * se + n.z * ce); q.x += .11 * up * smoothstep(0., .28, -q.z); a = mix(a, .28, up); c = cos(a); s = sin(a); }
  else q.x *= 1. + still * .35 * smoothstep(0., -.8, q.y) * fract(seed * 3.7); // feet apart
  q = vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c); n = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
  if (arm < .5) { float knee = pivot * .5, k = max(-q.y - knee, 0.), b = max(0., cos(phase) * side) * amp; q.z += k * b * .9; q.y += k * b * .3; }
  return q + vec3(0., pivot, 0.);
}
vec3 placed(inout vec3 n){
  vec3 p = aPos; n = aNorm;
  if (uKind == 2) p = limb(p, aUV.x, aUV.y, iExtra.x, iExtra.y, iExtra.z, n), p.y += abs(cos(iExtra.x)) * .03 * iExtra.y;
  vec3 q = vec3(dot(iA.xyz, p) + iA.w, dot(iB.xyz, p) + iB.w, dot(iC.xyz, p) + iC.w);
  n = normalize(vec3(dot(iA.xyz, n), dot(iB.xyz, n), dot(iC.xyz, n)));
  if (uKind == 3) { float w = p.y * .05; q.xz += vec2(sin(uTime * 1.3 + iA.w + p.y), cos(uTime * 1.1 + iC.w + p.x * 2.)) * w * .16 + sin(uTime * 4. + p.x * 9. + p.z * 7.) * .012; }
  return uKind == 1 ? q : q - uEye;
}
`;

// ---------------------------------------------------------------- everything except façades

export const SOLID_VS = `${HEAD}${VERT_IO}${PLACE}
out vec3 vRel, vN, vCol, vTint; out vec2 vUV; out vec4 vExtra; flat out int vMat; out vec3 vLocal;
void main(){ vec3 n; vRel = placed(n); vN = n; vCol = aCol.rgb; vTint = iTint.rgb; vUV = aUV; vExtra = iExtra; vMat = int(aMat + .5); vLocal = aPos; gl_Position = uVP * vec4(vRel, 1.); }`;

export const SOLID_FS = `${HEAD}${LIGHT}
in vec3 vRel, vN, vCol, vTint, vLocal; in vec2 vUV; in vec4 vExtra; flat in int vMat; out vec4 o;
uniform sampler2D uSigns, uAds, uNames, uGauge; uniform float uIndoor;
vec3 T3(vec2 u){ return vec3(0., -u.y, u.x); }
vec3 people(int m, float s){
  float a = fract(s * 7.13), b = fract(s * 13.7), c = fract(s * 29.3);
  if (m == 20) return mix(${vec(W.skin[0])}, ${vec(W.skin[1])}, a);
  if (m == 21) return ${shares('b', W.top)};
  if (m == 22) return ${shares('c', W.legs)};
  if (m == 23) return ${shares('a', W.hair)};
  if (m == 25) return ${shares('c', W.bag)};
  return ${shares('b', W.shoes)};
}
/** What someone wears at this point of the body. The edges come from the shape, so they stay sharp however few triangles there are. */
int worn(int m, vec3 L, float hem, float seed){
  bool arm = abs(L.x) > .19;
  if (m == 25 || (m == 23 && L.y < 1.58)) return m;
  if (L.y > 1.565) return abs(L.x) > .0775 && L.y < 1.655 && L.z < .03 && m == 20 ? 20 : L.z > (L.y > 1.645 ? -.034 - (L.y - 1.645) * 1.05 : -.034 + (1.645 - L.y) * 1.1) + .0015 * sin(L.x * 210. + L.y * 60. + seed * 40.) ? 23 : 20;
  if (L.y > 1.475 + .028 * step(.5, fract(seed * 11.3)) + .06 * smoothstep(.09, .04, abs(L.x)) + step(.085, abs(L.x))) return 20;
  if (arm) return L.y < (fract(seed * 17.3) < .5 ? 1.17 : .885) ? 20 : 21;
  return L.y > hem ? 21 : L.y > .085 ? 22 : 24;
}
/** Eyes, brows and mouth, painted on. p is measured from the middle of the head. */
vec3 face(vec3 c, vec3 p){
  if (p.z > -.05) return c;
  float x = abs(p.x), eye = length(vec2(x - .031, (p.y - .012) * 1.7));
  c *= 1. - .45 * smoothstep(.032, .008, eye); c = mix(c, vec3(.025, .018, .014), smoothstep(.0125, .006, eye) * .85); c *= 1. - .25 * smoothstep(.02, .0, length(vec2(x, p.y + .03) * vec2(1., .8))); c *= 1. - .22 * smoothstep(-.05, -.09, p.y);
  c = mix(c, vec3(.04, .025, .018), smoothstep(.004, .002, abs(p.y - .034 + x * .06)) * smoothstep(.0225, .018, abs(x - .031)) * .8);
  return mix(c, vec3(.3, .1, .085), smoothstep(.005, .0025, abs(p.y + .052 - x * .08)) * smoothstep(.026, .02, x) * .75);
}
/** Fallen leaves, painted: how much of one covers this point, and its own number. They gather where the wind leaves them. */
vec2 leaves(vec2 p, float much){
  vec2 q = p * 9., id = floor(q); float h = hash(id + 3.), t = h * 40.; vec2 f = q - id - .3 - .4 * vec2(hash(id), hash(id + 9.)); f = vec2(f.x * cos(t) - f.y * sin(t), f.x * sin(t) + f.y * cos(t));
  return vec2(step(hash(id + 5.), much) * smoothstep(.03, -.03, abs(f.y) - .13 * (1. - f.x * f.x * 9.) * (.6 + h)) * step(abs(f.x), .33), h);
}
void main(){
  vec3 V = normalize(vRel), N = normalize(vN), P = vRel + uEye; float dist = length(vRel);
  bool inside = dot(N, V) > 0.; if (inside && vMat != 34) N = -N;
  vec3 base = lin(vCol), glow = vec3(0.); float f0 = .03, rough = 1., occ = mix(.92, 1., smoothstep(0., 22., P.y)), metal = 0., relief = 0.;
  vec4 n1 = texture(uNoise, P.xz * .11 + P.y * .07), n2 = texture(uNoise, P.xz * .83 + P.yy * .61);
  bool lamp = false; int m = vMat; if (m >= 20 && m <= 25) m = worn(m, vLocal, vCol.r * 2., vExtra.z);
  if (m == 30) {
    vec4 a = texture(uNoise, P.xz * .0131), b = texture(uNoise, P.xz * .21), k = texture(uNoise, P.xz * .047);
    float near = smoothstep(60., 6., dist), w = dist * .0016 + .004;
    vec4 g1 = texture(uNoise, P.xz * .9), g2 = texture(uNoise, P.zx * 2.1); float grit = g1.b * .5 + g2.b * .5, edgeLight = (stones(P.xz, .9) + stones(P.xz, 2.1) * .8) * near;
    base = ${vec(G.asphalt)} * (.8 + .4 * a.r) * (.88 + .24 * b.a);
    float track = 0.;
    if (vCol.b < .1) { // inside a street: across it, and along it
      float hw = vCol.r * 20., x = vUV.x, s = vUV.y, in_ = hw - 2.4, n = max(1., floor(in_ * 2. / 3.4 + .5)), lw = in_ * 2. / n, l = (fract((x + in_) / lw) - .5) * lw, on = smoothstep(in_ + .1, in_ - .2, abs(x));
      float long_ = texture(uNoise, vec2(x * .33 + id2(P.xz), s * .011)).a, fine = texture(uNoise, vec2(x * 1.7, s * .017)).a;
      track = smoothstep(.42, .1, abs(abs(l) - .78)) * on; base *= 1. + track * .16; // polished by tyres
      base *= 1. - on * .34 * smoothstep(.5, .05, abs(l)) * (.45 + .8 * long_); // oil dropped between them
      base *= .86 + .28 * long_; base *= .93 + .14 * fine;
      base *= 1. - (1. - on) * .34 * smoothstep(.42, .8, texture(uNoise, vec2(x * .4, s * .09)).a); // and under parked cars
      base *= 1. - .55 * smoothstep(.02 + w, .004, abs(x - .35 * (long_ - .5) - (n > 1.5 ? lw * .5 : 0.))) * smoothstep(90., 15., dist) * step(.3, long_);
      float gut = hw - abs(x); // a band of concrete, a line of grime, then asphalt
      if (gut < .75) { float strip = smoothstep(.46 + w, .46 - w, gut); vec3 pale = vec3(.235, .215, .18) * (.62 + .6 * b.a) * (.85 + .3 * g1.b) * (1. - .5 * smoothstep(.02 + w, .005, abs(fract(s / 3.05) - .5) * 3.05)); base = mix(base, pale, strip); base *= 1. - .55 * smoothstep(.09, .0, abs(gut - .49)) * (.4 + long_); base = mix(base, vec3(.06, .05, .036), smoothstep(.3, .0, gut) * (.3 + .7 * b.a)); }
    } else base *= 1. - .22 * smoothstep(.5, .78, texture(uNoise, P.xz * .031 + 3.).a);
    vec2 cell = vec2(8., 12.), id = floor(P.xz / cell), f = P.xz - id * cell; float h = hash(id);
    vec2 size = vec2(1. + 2.6 * hash(id + 7.), 1.4 + 6. * hash(id + 9.)), q = abs(f - vec2(.6 + 3.6 * hash(id + 3.), .8 + 5. * hash(id + 5.)) - size * .5) - size * .5; float edge = max(q.x, q.y) + (b.a - .5) * .12;
    if (h < .42) { // where the street was dug up and filled again
      base *= mix(1., h < .3 ? .56 : 1.24, smoothstep(w, -w, edge)); base *= 1. - .5 * smoothstep(.035 + w, .015, abs(edge + .02)) * smoothstep(.12, .02, w);
    } else if (h > .72) { // an iron cover
      float d = length(f - vec2(4.5, 7.5)); vec2 g = abs(fract((f - vec2(4.5, 7.5)) * 11.) - .5); float on = smoothstep(.37 + w, .37 - w, d);
      base = mix(base, vec3(.05, .046, .042) * (.7 + .8 * step(.27, max(g.x, g.y)) * near), on); base *= 1. - .55 * smoothstep(.03 + w, .01, abs(d - .39)); rough = mix(1., .6, on);
    }
    base *= 1. - .3 * smoothstep(.03, .008, k.g) * smoothstep(.45, .62, a.a) * smoothstep(140., 20., dist); // cracks filled with tar
    float worn = smoothstep(.57, .72, texture(uNoise, P.xz * .027 + 7.).r); if (worn > 0. && dist < 45.) { // where the surface breaks up
      vec2 q = P.xz * 2.3 + (texture(uNoise, P.xz * .09).ra - .5) * .8 + (g1.rb - .5) * .1; float gap = plates(q), wide = (.012 + .11 * pow(texture(uNoise, P.xz * .37).a, 2.)) * (.35 + worn), fade = smoothstep(0., .5, worn) * smoothstep(45., 14., dist);
      if (worn > .55) gap = min(gap, plates(q * 2.3 + 9.) + .9 * (1. - worn));
      float deep = fade * smoothstep(wide + dist * .002, wide * .25, gap); base = mix(base, ${vec(G.crack)}, deep * .86);
      if (dist < 14.) base *= 1. + .45 * fade * (1. - deep) * smoothstep(wide * 2.6, wide, plates(q + uSun.xz * .07)) * smoothstep(14., 5., dist); // the side of a crack that faces the sun
      base *= 1. - .3 * fade * worn * smoothstep(.5, .75, g1.b * .6 + g2.b * .4); // crumbled
    }
    base *= max(.3, 1. + (grit - .5) * mix(.8, 1.5, near)); base *= 1. + grain(P.xz, dist) * mix(.35, .95, near); relief = edgeLight * 1.1; base += vec3(.075, .07, .06) * smoothstep(.74, .84, g2.b * .6 + g1.b * .4) * near; base *= 1. - .5 * smoothstep(.3, .2, g2.b * .5 + g1.b * .5) * near; // pale stones in dark tar
    f0 = ${fl(X.ASPHALT.reflect)}; rough = min(rough, ${fl(X.ASPHALT.rough)});
    if (dist < 30.) { float edge_ = vCol.b < .1 ? smoothstep(2.2, .2, vCol.r * 20. - abs(vUV.x)) : 0.; vec2 lf = leaves(P.xz, (.02 + .5 * edge_ * edge_) * smoothstep(.42, .62, k.a)); base = mix(base, mix(${vec(G.leafDark)}, ${vec(G.leafPale)}, lf.y), lf.x * smoothstep(30., 18., dist)); }
  } else if (m == 31 || m == 36) {
    vec2 g = vUV / 1.52, f = abs(fract(g) - .5); vec2 id = floor(g); float w = fwidth(g.x) + fwidth(g.y);
    float joint = smoothstep(.5 - .006 - w * .8, .5 - .001, max(f.x, f.y) + (n2.b - .5) * .006) * (.35 + .9 * n1.a) * smoothstep(.5, .08, w);
    float h = hash(id);
    base = mix(${vec(G.slab)}, ${vec(G.slabGrey)}, step(.72, h)) * (.8 + .3 * hash(id + 7.));
    base *= .62 + .7 * n1.r; base *= .86 + .28 * n2.b; { float near = smoothstep(40., 5., dist); base *= max(.4, 1. + ((texture(uNoise, P.xz * 2.7).b - .5) * .7 + stones(P.xz, 2.7) * .7) * near); } base *= 1. - .45 * smoothstep(.03, .008, texture(uNoise, P.xz * .06 + 5.).g) * smoothstep(.5, .6, n1.a); base *= 1. - .42 * smoothstep(.46, .74, texture(uNoise, P.xz * .043).a); base = mix(base, vec3(.13, .115, .09), .5 * smoothstep(.5, .72, texture(uNoise, P.xz * .19 + 2.).a * .7 + n2.r * .3)); base *= 1. - .55 * joint; base *= 1. + grain(P.xz, dist) * .5;
    vec2 gc = floor(P.xz * 1.9), gp = P.xz * 1.9 - gc; float gum = length(gp - .2 - .6 * vec2(hash(gc), hash(gc + 11.))); base *= 1. - .5 * step(.35, hash(gc + 5.)) * smoothstep(.055, .035, gum) * smoothstep(40., 10., dist); base *= 1. - .16 * smoothstep(.5, .8, texture(uNoise, P.xz * .13).a);
    if (dist < 30.) { vec2 lf = leaves(P.xz + 40., .4 * smoothstep(.5, .72, texture(uNoise, P.xz * .061).a)); base = mix(base, mix(vec3(.12, .07, .025), vec3(.3, .19, .06), lf.y), lf.x * smoothstep(30., 18., dist)); }
    if (m == 36) base *= .62;
  } else if (m == 32) { base = ${vec(G.kerb)} * (.7 + .5 * n2.r) * (.85 + .3 * n1.a); base *= 1. - .5 * smoothstep(.985, 1., abs(fract(vUV.x / 1.8) * 2. - 1.)); }
  else if (m == 33) {
    float wear = texture(uNoise, P.xz * .9).a * .55 + texture(uNoise, P.xz * 3.1).b * .45; base = mix(vec3(dot(base, vec3(.3, .59, .11))), base, .82) * .8;
    wear = wear * .8 + .2 * texture(uNoise, P.xz * .19).a; float q = plates(P.xz * 2.3 + (texture(uNoise, P.xz * .09).ra - .5) * .8); base = mix(base * (.74 + .3 * n2.r) * (.9 + .2 * n1.a), vec3(.09, .083, .074), max(smoothstep(.56, .68, wear) * .8, smoothstep(.05, .01, q) * .6 * smoothstep(.45, .6, n1.a))); base *= 1. + grain(P.xz, dist) * .5;
  } else if (m == 34 || m == 37) {
    float a = texture(uNoise, P.xz * .013).r, b = texture(uNoise, P.xz * .23).a;
    base = mix(${vec(G.grass)}, ${vec(G.dryGrass)}, smoothstep(.42, .72, a + (b - .5) * .4)) * (.75 + .5 * n2.b);
    if (m == 37) base = lin(vCol) * (.8 + .4 * a);
    else { float leaf = step(.66, texture(uNoise, P.xz * .9).b * .5 + texture(uNoise, P.xz * .17).r * .5); base = mix(base, vec3(.42, .25, .04), leaf * .65); N = normalize(N + vec3(n2.b - .5, 0., n2.r - .5) * .5); }
  } else if (m == 35) base = lin(vCol) * (.8 + .4 * n1.r) * (.94 + .12 * n2.b);
  else if (m == 0) base *= .9 + .2 * n2.r;
  else if (m == 1 || m == 18) { if (m == 18) {
    base = lin(vTint);
    if (vCol.b > .1) {
      float wz = vLocal.z < 0. ? vLocal.z + vCol.r * 4. : vLocal.z - vCol.g * 4., arch = length(vec2(wz, vLocal.y - vCol.b)) - vCol.b - .045; if (arch < 0.) discard;
      base *= .35 + .65 * smoothstep(.012, .03, arch); base *= 1. + .55 * smoothstep(.022, .034, arch) * smoothstep(.055, .038, arch); occ *= mix(.5, 1., smoothstep(.24, .78, vLocal.y));
      // what is painted on: panel gaps, lamps, bumpers. ax and y run across an end, e is the way in from it
      float hl = vCol.r * 4. + .92, ax = abs(vLocal.x), y = vLocal.y, e = hl - abs(vLocal.z), w = .0045 + dist * .0008, gap = 9.; bool front = vLocal.z < 0.;
      vec4 K = vCol.b < .35 ? vec4(.93, .66, .82, .36) : vCol.b < .372 ? vec4(1.06, .82, 1.0, .52) : vCol.b < .387 ? vec4(1.12, .9, 1.02, .58) : vec4(1.25, .98, 1.12, .7); // belt, nose, top of the tail lamp, its inner edge
      if (e > .5 && ax > .8 && y < 1.2 && y > .31) gap = min(abs(vLocal.z - vUV.x), abs(vLocal.z - vUV.y));
      if (e < .52 && y < K.x - .02) gap = min(gap, abs(y - (front ? K.y - .2 : .56))); // bumpers
      if (front && N.y > .45 && y < K.x + .15) gap = min(gap, abs(ax - .66)); if (!front && y > .56 && e < .1 && vCol.b < .387) gap = min(gap, abs(ax - .5));
      if (vCol.b > .387) { // a van: a trade's colours, a sliding door, two doors behind, ribs, and rain marks from the roof
        float st = fract(dot(vTint, vec3(3.1, 5.7, 9.3)) + floor(vCol.r * 9.) * .37), side_ = step(.8, ax), back = step(e, .3) * float(!front), len_ = vLocal.z + .2;
        vec3 ink = st < .35 ? vec3(.02, .07, .2) : st < .65 ? vec3(.3, .03, .025) : vec3(.03, .12, .06); float sweep = y - 1.32 - .1 * sin(vLocal.z * .9 + .6);
        if (side_ > .5 && vLocal.z > -1.1) { base = mix(base, ink, step(abs(sweep), .1) + step(abs(sweep - .19), .025)); gap = min(gap, min(max(abs(abs(len_ - .15) - .62), y - 2.05), max(abs(y - 2.05), abs(len_ - .15) - .62))); }
        if (back > .5) gap = min(gap, min(ax, abs(ax - .82)));
        base *= 1. - .1 * side_ * smoothstep(.42, .5, abs(fract(vLocal.z * 1.1) - .5)); base *= 1. - .35 * smoothstep(.5, .75, texture(uNoise, vec2((ax < .8 ? vLocal.x : vLocal.z) * .9 + st, y * .05)).a) * smoothstep(1., 2.3, y);
      }
      base *= 1. - .8 * smoothstep(w * 1.8, w * .5, gap);
      float cowl = vCol.b < .35 ? -.92 : vCol.b < .372 ? -1. : vCol.b < .387 ? -1.05 : -2.2; base = mix(base, vec3(.014), smoothstep(.075, .06, abs(vLocal.z - cowl + .035)) * step(.35, N.y) * step(ax, .82)); // where the wipers rest
      base = mix(base, vec3(.012), smoothstep(.012, .0, abs(y - K.x - .014) - .012) * step(.72, ax) * step(1.25, e)); // rubber under the windows
      float fold = K.x - .2; N = normalize(N + vec3(0., (smoothstep(.0, .012, y - fold) * smoothstep(.1, .02, y - fold) * .7 - smoothstep(.0, .012, fold - y) * smoothstep(.26, .02, fold - y) * .45 + smoothstep(.09, .0, abs(y - .42)) * .4) * step(.6, ax) * step(.3, e), 0.));
      if (front && e < .34 && vCol.b < .4) { // the air intake under the bumper, and a pocket for the fog lamp
        float mouth = max(abs(y - .43) - .055, ax - .56 + (y - .43) * .6), pocket = max(abs(y - .44) - .05, abs(ax - .73) - .07), cut = min(mouth, pocket);
        base = mix(base, vec3(.01) + .035 * smoothstep(.3, .45, abs(fract(y * 38.) - .5)) * step(mouth, 0.), smoothstep(.004, -.004, cut)); base *= 1. + .5 * smoothstep(.012, .002, abs(cut - .008)) * step(y, .43); }
      float skirt = e < .5 ? (front ? .3 : .33) + .05 * smoothstep(.62, .5, ax) : .275; base = mix(base, vec3(.013), smoothstep(.006, -.006, y - skirt));
      float top = front ? K.y - .035 + .11 * smoothstep(0., .5, e) : K.z - .03 * smoothstep(0., .35, e), tall = front ? .125 : vCol.b < .35 ? .15 : .3, style = fract(dot(vTint, vec3(3.1, 5.7, 9.3)));
      float d = max(max(y - top, top - tall - y), max((front ? .44 : K.w) - ax, e - (front ? .44 : .33) + (top - y) * (front ? .9 : -.4)));
      if (d < 0.) {
        float rim = smoothstep(0., -.014, d); f0 = .06; rough = .03; metal = 0.;
        if (front) { float eye = min(length(vec2(ax - .52, y - top + tall * .52)), length(vec2(ax - .63, y - top + tall * .46))); base = vec3(.03) + .05 * smoothstep(.2, .8, fract(ax * 21.)); base = mix(base, vec3(.2, .205, .21), smoothstep(.052, .02, eye)); base = mix(base, vec3(.42), smoothstep(.018, .008, eye)); float strip = smoothstep(.007, .003, abs(d + .02)) * step(top - tall * .5, y); base = mix(base, vec3(.42), strip); glow = vec3(1., .93, .8) * (smoothstep(.045, .02, eye) * 9. + strip * 2.) * uNight; }
        else { float strip = smoothstep(.009, .004, abs(d + .03)) + step(.5, style) * smoothstep(.01, .005, abs(y - top + tall * .5)); base = mix(vec3(.05, .003, .004), vec3(.3, .012, .01), min(strip, 1.)) * (.7 + .5 * smoothstep(.2, .5, abs(fract(ax * 34.) - .5))) * (.55 + .8 * smoothstep(top - tall, top, y)); if (y < top - tall * .74 && ax < K.w + .2) base = vec3(.2, .185, .17); glow = vec3(1., .03, .015) * (.5 + strip * 3.) * uNight; }
        base *= .3 + .7 * rim;
        o.a = 1.; lamp = true;
      }
    } else base = mix(base, vec3(.02), smoothstep(.34, .31, vLocal.y)); if (!inside && vCol.b > .1 && vUV.x != 0.) { // the skin's normals point inwards, so this is its far side seen through an arch
      o = vec4(vec3(.004), 1.); return; } } if (!lamp) { base = mix(vec3(dot(base, vec3(.3, .59, .11))), base, .88) * .82; float d1 = texture(uNoise, vLocal.zy * vec2(.5, .8) + vTint.rb).a, dust = smoothstep(.95, .25, vLocal.y + (d1 - .5) * .6) * .55 * (.45 + texture(uNoise, vLocal.zy * vec2(3.1, 1.1)).b) + .3 * smoothstep(.6, .95, N.y) * d1; base = mix(min(base, vec3(.42)), vec3(.13, .115, .095), min(dust, .7) * .6); f0 = ${fl(X.TINT.reflect)}; rough = ${fl(X.TINT.rough)} + .3 * dust; metal = .1; } }
  else if (m == 2) { base = vec3(.012, .014, .016); ${skin('GLASS')}
    if (dist < 45. && vLocal.y < 1.75) { // through the glass: seats against the light from the far side
      float z = abs(fract((vLocal.z + .32) / .92) - .5) * .92, seat = smoothstep(.02, -.02, max(z - .13 - .1 * smoothstep(1.2, 1.1, vLocal.y), vLocal.y - 1.3)); if (abs(vLocal.x) < .62) { float x = abs(abs(vLocal.x) - .37); seat = smoothstep(.02, -.02, max(x - .13 - .1 * smoothstep(1.2, 1.1, vLocal.y), vLocal.y - 1.3)); }
      glow = ambient(vec3(0., .3, 0.)) * vec3(.03, .03, .028) * (1. - .85 * seat) * smoothstep(.85, 1.3, vLocal.y);
    }
    if (vUV.x > .5) { float in_ = vUV.x < 1.5 ? min(vUV.y, 1. - vUV.y) : (vUV.x < 2.5 ? vUV.y : 1. - vUV.y) * 1.4, seal = smoothstep(.1, .085, in_); base = mix(base, vec3(.006), seal); glow *= 1. - seal; f0 = mix(f0, .02, seal); rough = mix(rough, .45, seal); } }
  else if (m == 15) {
    vec2 u = vUV; if (u.x > 1.5) { u.x = 3. - u.x; vec2 g = u * vec2(9., 2.6) - vec2(1., .55), c = floor(g), f = fract(g); float ink = 0.; if (c.x >= 0. && c.x <= 7. && c.y == 0. && c.x != 3. && f.x > .1 && f.x < .82 && f.y > .06 && f.y < .94) { const int G[18] = int[18](31599, 11415, 29671, 29647, 23497, 31183, 31215, 29257, 31727, 31695, 11245, 14627, 31143, 31140, 23533, 23469, 18727, 27501); int g_ = int(hash(vec2(c.x, floor(vTint.r * 90.) + floor(vTint.b * 70.))) * (c.x < 3. ? 8. : 10.)) + (c.x < 3. ? 10 : 0); int bit = int((f.x - .1) / .24) + 3 * int((.94 - f.y) / .176); ink = float((G[g_] >> (14 - bit)) & 1); } base = mix(vec3(.48, .45, .36), vec3(.05, .06, .12), ink * smoothstep(25., 12., dist)); base *= smoothstep(0., .06, min(min(u.x, 1. - u.x) * 2., min(u.y, 1. - u.y))) * .6 + .4; rough = .5; }
    else { float edge = min(min(u.x, 1. - u.x) * 5., min(u.y, 1. - u.y)), slat = smoothstep(.25, .45, abs(fract(u.y * 6.) - .5)); float badge = smoothstep(.012, 0., abs(length((u - vec2(.5, .55)) * vec2(3.6, 1.) ) - .22) - .035) * vCol.r;
      base = vec3(.012) + vec3(.05) * slat; float chrome = max(smoothstep(.07, .05, edge) * vCol.r, badge); base = mix(base, vec3(.55), chrome); metal = chrome > .5 ? 1. : 0.; f0 = mix(.05, .6, chrome); rough = .2; }
  } else if (m == 16 || m == 17) { // a lamp behind a clear cover
    float u = fract(abs(abs(vLocal.x) - abs(vLocal.z)) * (m == 16 ? 3.1 : 6.2)), v = vUV.y; float rim = smoothstep(.0, .12, min(v, 1. - v)); vec2 q = vec2((u - .5) * (m == 16 ? 2. : 1.), (v - .5) * 1.05); float eye = smoothstep(.42, .36, length(q)), core = smoothstep(.2, .1, length(q));
    if (m == 16) { base = mix(vec3(.06), vec3(.3), eye * (.4 + .6 * smoothstep(.1, .4, v))); base = mix(base, vec3(.62), core); base = mix(base, vec3(.75), smoothstep(.86, .9, v) * .7); base *= rim; glow = vec3(1., .92, .78) * (core * 9. + eye * 1.5) * uNight; }
    else { base = mix(vec3(.12, .004, .004), vec3(.36, .012, .01), smoothstep(.3, .5, abs(fract(v * 5.) - .5)) * .6 + core * .5) * rim; glow = vec3(1., .03, .015) * (.7 + core * 2.) * 1.3 * uNight; }
    ${skin('HEAD')}
  } else if (m == 19) { // a cast wheel
    float R = length(vUV); if (R > 1.) discard; float an = atan(vUV.y, vUV.x), count = floor(5. + 7. * fract(dot(vTint, vec3(7.3, 11.7, 5.1)))), sp = abs(fract(an / 6.2832 * count) - .5), spoke = smoothstep(.3, .24, sp + .1 * R), lip = smoothstep(.86, .9, R), hub = smoothstep(.27, .24, R);
    float solid = max(max(spoke, lip), hub); if (solid < .5) discard; base = mix(vec3(.045), vec3(.3, .3, .29), smoothstep(.3, .6, fract(dot(vTint, vec3(17.3, 5.1, 9.7))))) * (.65 + .35 * n2.a) * (1. - .5 * smoothstep(.3, .0, abs(R - .27))); base *= .55 + .45 * smoothstep(.0, .2, .3 - sp - .1 * R + lip + hub); N = normalize(N + (T3(vUV) * (sp - .1) * .8)); f0 = .3; rough = .28; metal = .5;
  } else if (m == 40) { vec2 q = abs(vUV); if (q.x + q.y == 0.) q = abs(vLocal.xz) / .42; float e = q == abs(vUV) ? smoothstep(1., .62, q.x) * smoothstep(1., .86, q.y) : smoothstep(1., .1, length(q)); o = vec4(vec3(0.), e * .62); return; }
  else if (m == 3) { ${skin('METAL')} metal = 1.; }
  else if (m == 4) { vec4 t = texture(uNoise, vec2(P.x + P.z, P.y) * .23); base *= .76 + .42 * t.r; base *= .92 + .16 * n2.b; }
  else if (m == 5) { base *= .5 + .2 * n2.b; ${skin('RUBBER')} }
  else if (m == 6) { glow = base * mix(vUV.x, vUV.y, uNight); base *= .4; }
  else if (m == 7) { vec4 t = texture(uSigns, vUV); base = lin(t.rgb); glow = base * uNight * .9; if (t.a < .4) discard; }
  else if (m == 8) { vec2 u = vUV; vec3 t = lin(texture(uAds, u).rgb); vec2 px = fract(u * vec2(2048., 1024.) * .5) - .5; float led = mix(1., .72 + .5 * (1. - dot(px, px) * 2.), smoothstep(40., 10., dist)); glow = t * led * mix(1.45, 1.15, uNight); base = vec3(.02); }
  else if (m == 9) { vec4 t = texture(uNoise, vec2(vUV.x * .6, vLocal.y * .16)); base *= .5 + .95 * t.a; N = normalize(N + vec3(t.r - .5, 0., t.a - .5) * .7); }
  else if (m == 10) { float g = texture(uNoise, vec2(vLocal.y * .05 + vUV.y, vUV.x * 3.)).a; base *= .6 + .7 * g; }
  else if (m == 11 || m == 20) { if (m == 20) base = people(m, vExtra.z); if (dist < 9.) base = face(base, vLocal - vec3(0., m == 20 ? 1.625 : 1.675, 0.)); base *= .92 + .14 * n2.r; base += vec3(.05, .012, .006) * pow(1. + dot(N, V), 2.); ${skin('SKIN')} }
  else if (m >= 21 && m <= 25) {
    vec4 t = texture(uNoise, vec2(vLocal.x * 1.9 + vLocal.z, vLocal.y * .8) + vExtra.z); base = people(m, vExtra.z) * (.94 + .12 * t.b); float bend = m == 22 ? smoothstep(.2, .0, abs(vLocal.y - .5)) + smoothstep(.22, .08, vLocal.y) : smoothstep(.22, .0, abs(vLocal.y - 1.04)) * .8, fold = sin(vLocal.y * 46. + vLocal.x * 21. * sign(vLocal.z) + 5. * texture(uNoise, vLocal.xy * .35 + vExtra.z).a) * bend * .5 + (texture(uNoise, vec2(vLocal.x * .5 + vLocal.z * .3, vLocal.y * .16) + vExtra.z).a - .5) * .7; base *= 1. + fold * .11; // cloth gathers at the waist, the knee and over the shoe
    if (m == 23) { // hair lies in strands from the crown, thinner and uneven at the ends
      float turn = atan(vLocal.x, vLocal.z - .01), st = texture(uNoise, vec2(turn * 1.9 + vLocal.y * .5, vLocal.y * .35 + vExtra.z)).a * .6 + texture(uNoise, vec2(turn * 5.3, vLocal.y * .8 + vExtra.z)).b * .4; base = people(m, vExtra.z) * (.35 + 1.35 * st) * (.6 + .4 * smoothstep(1.5, 1.72, vLocal.y)); N = normalize(N + (st - .5) * 1.1 * vec3(cos(turn), .2, -sin(turn))); rough = .6; f0 = .045; }
    if (m == 21 && vLocal.z < -.03 && abs(vLocal.x) < .17 && fract(vExtra.z * 23.7) < .45) { float open_ = .028 + .055 * smoothstep(1.05, 1.45, vLocal.y) + .003 * sin(vLocal.y * 17. + vExtra.z * 9.), e = abs(vLocal.x) - open_; if (e < 0.) base = mix(vec3(.36, .34, .31), vec3(.05, .055, .07), step(.6, fract(vExtra.z * 31.1))) * (.8 + .3 * t.a); base *= 1. - .6 * smoothstep(.014, .0, abs(e)); }
    else if (m == 21 && vLocal.z < 0.) base *= 1. - .6 * smoothstep(.007, .003, abs(vLocal.x)) * step(.5, fract(vExtra.z * 17.3)) * step(vLocal.y, 1.42) * step(vLocal.y, 1.3 + fract(vExtra.z * 5.) * .3); // a jacket front
    if (m == 24) base = vLocal.y < .028 ? base * .35 + .012 : base * (.75 + .4 * smoothstep(.03, .09, vLocal.y)); // a sole
    if (m == 22) base *= 1. - .5 * smoothstep(.012, .004, abs(vLocal.y - vCol.r * 2.)); N = normalize(N + vec3(fold * .6, fold * .95, 0.));
  }
  else if (m == 12) { base *= .6 + .8 * texture(uNoise, vLocal.xy * 1.2 + vLocal.zy).a; }
  else if (m == 13) { glow = vec3(1., .78, .5) * 6. * uNight; base = vec3(.7); }
  else if (m == 14) {
    float t = mod(uTime + fract(vUV.y) * 60., 60.), g = floor(vUV.y) > .5 ? mod(t + 30., 60.) : t; float on = g < 26. ? 2. : g < 29.5 ? 1. : 0.;
    vec3 c = vUV.x < .5 ? vec3(1., .06, .03) : vUV.x < 1.5 ? vec3(1., .5, .02) : vec3(.06, 1., .45);
    if (vUV.x > 3.5) { on = g > 32. && g < 54. ? 4. : 5.; c = vUV.x < 4.5 ? vec3(.95, 1., 1.) : vec3(1., .32, .05); }
    base = c * .06; if (abs(on - vUV.x) < .4) glow = c * 3.2;
  } else if (m == 38) { base = vec3(.01); glow = lin(texture(uGauge, vUV).rgb) * mix(.9, .5, uNight); ${skin('GAUGE')} }
  else if (m == 39) { base = lin(texture(uNames, vUV).rgb); glow = base * .25 * uNight; }
  float sh = dot(N, uSun) > 0. ? shadowAt(vRel, N) : 0.;
  base *= max(.4, 1. + relief * (.2 + .8 * sh));
  vec3 c = shade(base * (1. - metal), N, vRel, occ, sh);
  if (sh < .9 && dist < 90. && P.y < 4.) c += base * (1. - metal) * uSunCol * .42 * thrown(P) * (1. - sh) * (.35 + .65 * max(N.y, 0.)) * smoothstep(90., 60., dist);
  vec3 R = reflect(V, N); float nv = -dot(N, V), F = fresnel(nv, f0) * (1. - rough * .85); if (m < 30) F *= m == 5 ? .12 : 1. - rough * .8;
  vec3 e = P.y < 60. && rough < .5 ? cityEnv(R, P, rough * 6.) : env(R, 1. + rough * 5.);
  if (m == 2) e = mix(vec3(dot(e, vec3(.3, .59, .11))), e, .6) * .62; // tinted glass
  if (rough >= .5) e *= mix(.2, 1., smoothstep(-.3, .1, R.y)); if (m == 18) e *= smoothstep(.22, .5, vLocal.y) * 1.35;
  c += e * (metal > .9 ? base * (.35 + .65 * (1. - rough)) : vec3(F)) * occ;
  vec3 H = normalize(uSun - V); float gl = pow(max(dot(N, H), 0.), mix(900., 12., sqrt(rough)));
  c += uSunCol * sh * gl * mix(3., .05, sqrt(rough)) * (metal > .9 ? base : vec3(F + .02)) * step(0., dot(N, uSun));
  c += uSunCol * sh * pow(1. - clamp(nv, 0., 1.), 4.) * pow(max(dot(V, uSun), 0.), 3.) * mix(.05, .16, base.g * 4.) * step(.5, rough); // rough ground shines when you ride into the sun
  if (m == 2 && uNight > .3) c += vec3(.004);
  o = vec4(fogged(c + glow, vRel), 1.);
}`;

export const LEAF_FS = `${HEAD}${LIGHT}
in vec3 vRel, vN, vCol, vTint, vLocal; in vec2 vUV; in vec4 vExtra; flat in int vMat; out vec4 o; uniform sampler2D uLeaf; uniform vec3 uRider;
void main(){
  { float t = dot(vRel, uRider) / max(dot(uRider, uRider), .01); if (t < .97 && smoothstep(1.5, 2.8, length(vRel - uRider * t)) < fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))))) discard; } // a gap in the tree through which the rider is seen; zero shuts it
  vec3 V = normalize(vRel), N = normalize(vN), P = vRel + uEye;
  if (vMat == 9) { vec4 t = texture(uNoise, vec2(vUV.x * .6, vLocal.y * .16)); vec3 b = lin(vCol) * (.5 + .95 * t.a); float peel = texture(uNoise, vec2(vUV.x * 1.3 + vExtra.x, vLocal.y * .55)).a; b = mix(b, b * vec3(1.75, 1.7, 1.45), smoothstep(.5, .56, peel)); b *= 1. - .55 * smoothstep(.035, .0, abs(peel - .5)); b *= .7 + .6 * texture(uNoise, vec2(vUV.x * 5., vLocal.y * 1.1)).b; // bark that comes off in plates
    if (dot(N, V) > 0.) N = -N; o = vec4(fogged(shade(b, N, vRel, .7, shadowAt(vRel, N)), vRel), 1.); return; }
  vec4 t = texture(uLeaf, vUV); float a = t.a;
  a = clamp((a - .38) / max(fwidth(a), .0001) + .5, 0., 1.);
  if (a < .1) discard;
  float h = fract(vCol.r * 3.1 + vExtra.x * 5.7), k = clamp(vExtra.x * .62 - .08 + (vCol.g - .5) * .5, 0., 1.);
  vec3 c = k < .5 ? mix(vec3(.09, .135, .032), vec3(.27, .29, .055), k * 2.) : mix(vec3(.4, .29, .05), vec3(.32, .16, .05), k * 2. - 1.);
  c *= t.rgb * 1.1 * (.55 + .8 * h) * mix(.62, 1.12, vCol.b); c = mix(vec3(dot(c, vec3(.3, .59, .11))), c, .78);
  { float back = max(dot(V, uSun), 0.); c = mix(c, c * vec3(1.55, 1.35, .5), back * back * vCol.b); }
  float sh = shadowAt(vRel, uSun), wrap = max(dot(N, uSun) * .55 + .45, 0.), clump = texture(uNoise, vec2(P.x + P.z, P.y * 1.3 - P.z) * .06).a, thru = (pow(max(dot(V, uSun), 0.), 2.) * 2.6 + .26) * (.35 + 1.5 * smoothstep(.38, .68, clump)); // some clumps glow, others stay dark
  vec3 light = uSunCol * sh * (wrap * .62 + thru * .62) * mix(.3, 1.05, vCol.b * vCol.b) + ambient(normalize(N + vec3(0., .7, 0.))) * mix(.12, 1., vCol.b) + lampLight(vRel, N);
  o = vec4(fogged(c * light, vRel), a);
}`;

// ---------------------------------------------------------------- façades

export const WALL_VS = `${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aWall; layout(location=2) in vec2 aTier; layout(location=3) in vec4 aCol; layout(location=4) in uvec4 aInfo; layout(location=5) in vec2 aN;
uniform mat4 uVP; uniform vec3 uEye;
out vec3 vRel; out vec2 vWall; flat out vec2 vTier; flat out vec4 vCol; flat out ivec4 vInfo; flat out vec2 vN;
void main(){ vRel = aPos - uEye; vWall = aWall; vTier = aTier * .1; vCol = aCol; vInfo = ivec4(aInfo); vN = aN; gl_Position = uVP * vec4(vRel, 1.); }`;

export const WALL_FS = `${HEAD}${LIGHT}${FACADE_GLSL}
in vec3 vRel; in vec2 vWall; flat in vec2 vTier; flat in vec4 vCol; flat in ivec4 vInfo; flat in vec2 vN; out vec4 o;
uniform sampler2D uSigns;

vec3 interior(vec3 ro, vec3 rd, vec3 size, float seed, float lit){
  // A box behind the glass: x across, y up, z inwards. Find the first wall the ray meets.
  vec3 inv = 1. / rd, t = max((vec3(-size.x * .5, 0., 0.) - ro) * inv, (vec3(size.x * .5, size.y, size.z) - ro) * inv);
  float k = min(min(t.x, t.y), t.z); vec3 h = ro + rd * k; vec3 c;
  vec3 paint = mix(vec3(.62, .56, .46), vec3(.42, .5, .52), hash(vec2(seed, 1.7)));
  if (hash(vec2(seed, 5.)) < .25) paint = vec3(.3, .17, .13);
  if (k == t.z) { c = paint; float sh = step(.12, fract(h.y * 1.7)) * step(h.y, 2.3); float shelf = floor(h.y * 1.7), wide_ = 3. + 6. * hash(vec2(shelf + floor(h.x / 1.3), seed)), it = floor(h.x * wide_), tall = .35 + .6 * hash(vec2(it, shelf + seed)); vec3 goods = .5 + .45 * cos(6.28 * (hash(vec2(floor(it / 3.), shelf) + seed) + vec3(0., .2, .45))); float on = step(fract(h.y * 1.7), tall) * step(.1, fract(h.x * wide_)); c = mix(c * .55, mix(vec3(.3, .25, .2), goods, .5) * (.35 + .6 * hash(vec2(it, shelf))), sh * on); c *= .55 + .45 * step(.06, abs(fract(h.y * 1.7) - .02)); }
  else if (k == t.y) c = rd.y > 0. ? vec3(.75) + 2.5 * step(.75, fract(h.x * .5)) * step(.4, fract(h.z * .6)) : vec3(.2, .15, .1);
  else { float it = floor(h.z * 3.5), r_ = floor(h.y * 1.9); c = paint * (.45 + .5 * hash(vec2(it, r_) + seed)) * (.6 + .4 * step(.08, fract(h.y * 1.9))); } // frames and shelves along the side
  if (ro.y + rd.y * k * .5 < 1.05 && h.z > 1.4) c = mix(c, vec3(.16, .1, .07), .6);
  return c * lit * exp(-h.z * .12);
}

/** A spray-can scribble in a box one metre wide: a line that swings and loops. Ours alone, it spells nothing. */
float scrawl(vec2 p, float id){
  float a = 15. + 8. * hash(vec2(id, 1.)), b = 23. + 14. * hash(vec2(id, 2.)), l = 9.; vec2 q;
  for (int i = 0; i <= 40; i++) { float t = float(i) / 40.; vec2 r = vec2(t * .86 - .43 + .085 * sin(t * a + id), (.15 - .07 * t) * sin(t * b + id * 2.) + .06 * cos(t * a * .5)); if (i > 0) { vec2 d = r - q, e = p - q; l = min(l, length(e - d * clamp(dot(e, d) / dot(d, d), 0., 1.))); } q = r; }
  return smoothstep(.022, .012, l);
}
vec3 marked(vec3 c, vec2 q, float seed, float much, float fw){ // tags, and the squares of paint that hid older ones
  if (q.y > 2.7 || fw > .12) return c;
  float k = floor(q.x / 1.7), id = k + seed * 13., h = hash(vec2(id, 61.)); vec2 p = vec2(fract(q.x / 1.7) * 1.7 - .85, q.y - 1. - .5 * hash(vec2(id, 62.)));
  if (h < much) { vec2 b = abs(p) - vec2(.35 + .4 * hash(vec2(id, 63.)), .3 + .35 * hash(vec2(id, 64.))); c = mix(c, vec3(dot(c, vec3(.36))) * (.65 + .8 * hash(vec2(id, 65.))) * vec3(1.04, 1., .93), smoothstep(.02, -.02, max(b.x, b.y)) * .8); }
  if (hash(vec2(id, 66.)) < much) { vec3 ink = hash(vec2(id, 67.)) < .6 ? vec3(.02) : lin(.45 + .4 * cos(6.283 * (hash(vec2(id, 68.)) + vec3(0., .33, .6)))); c = mix(c, ink, scrawl(p * (.75 + .5 * h), id) * .85 * smoothstep(.12, .03, fw)); }
  return c;
}
void main(){
  vec3 P = vRel + uEye, V = normalize(vRel), wall = lin(vCol.rgb); wall = mix(vec3(dot(wall, vec3(.3, .59, .11))) * vec3(1.02, 1., .96), wall, .58); float dist = length(vRel), seed = vCol.a * 255.;
  int style = vInfo.x; bool front = (vInfo.y & 1) != 0, shop = (vInfo.y & 2) != 0, roof = (vInfo.y & 4) != 0;
  vec4 big = texture(uNoise, P.xz * .017 + P.y * .011);
  if (roof) {
    float h = hash(vec2(seed, 9.)); vec4 r1 = texture(uNoise, P.xz * .09), r2 = texture(uNoise, P.xz * .6);
    vec3 b = h < .34 ? vec3(.33, .335, .34) : h < .72 ? vec3(.16, .16, .165) : vec3(.27, .25, .225);
    if (style == 8) b = wall;
    b *= (.72 + .5 * r1.r) * (.9 + .2 * r2.b); b *= 1. - .25 * smoothstep(.6, .63, r1.a);
    float sh = shadowAt(vRel, vec3(0., 1., 0.));
    o = vec4(fogged(shade(b, vec3(0., 1., 0.), vRel, .95, sh), vRel), 1.); return;
  }
  vec3 N = vec3(vN.x, 0., vN.y), T = vec3(-vN.y, 0., vN.x);
  if (dot(N, V) > 0.) { // the inside of a parapet
    vec3 b = wall * .6 + .05; o = vec4(fogged(shade(b, -N, vRel, .8, shadowAt(vRel, -N)), vRel), 1.); return;
  }
  float s = vWall.x, len = vWall.y, y = P.y; int k = style * 7;
  float base = vTier.x + (vTier.x > .5 ? .2 : shop ? SHOP_H : FA[k + 6]), room = vTier.y - base - TOP_H;
  float rows = max(0., floor(room / FA[k] + .5)), fh = rows > 0. ? room / rows : FA[k];
  float bays = max(1., floor(len / FA[k + 1] + .5)), bw = len / bays;
  float row = floor((y - base) / fh), bay = clamp(floor(s / bw), 0., bays - 1.), a = s - (bay + .5) * bw, b = y - base - row * fh;
  float hw = min(FA[k + 2], bw * .42), s0 = FA[k + 3], s1 = FA[k + 4], deep = FA[k + 5] * 1.5;
  float fw = max(fwidth(s), fwidth(y));
  bool brick = (style <= 1 || style == 3 || style == 7) && !(style == 0 && mod(seed, 5.) < 2.) && vCol.r > vCol.b + .06;
  bool win = row >= 0. && row < rows && style != 8, ground = y < base && vTier.x < .5;
  if (!front) win = win && hash(vec2(bay + seed, 3.1)) < .3 && style < 5;
  if (ground) { row = -1.; b = y; win = front && style != 8 && !shop; s0 = style == 0 ? .2 : 1.; s1 = style == 0 ? .95 : base - .9; }
  float ln = dot(uSun, N), sh = ln > 0. ? shadowAt(vRel, N) : 0., occ = mix(.88, 1., smoothstep(0., 24., y)) * mix(.75, 1., smoothstep(0., .7, y));
  vec3 vt = vec3(dot(V, T), V.y, max(-dot(V, N), .02)); // x along the wall, y up, z inwards
  vec3 lt = vec3(dot(uSun, T), uSun.y, max(ln, .02));
  float near = smoothstep(.09, .02, fw);

  // ---------- shop front
  if (shop && ground && front) {
    float n = max(1., floor(len / 5.6 + .5)), sw = len / n, u = (floor(s / sw) + .5) * sw, x = s - u, id = floor(s / sw) + seed * 3.;
    vec3 frame = hash(vec2(id, 2.)) < .5 ? vec3(.022, .024, .026) : hash(vec2(id, 4.)) < .5 ? vec3(.03, .055, .045) : vec3(.12, .035, .03);
    float hx = sw * .5 - .28, pane = 1.25; vec3 c; vec3 glow = vec3(0.);
    if (hash(vec2(id, 71.)) < .16 && abs(x) < hx && y > .08 && y < 3.2) { // rolled down for the day
      float rib = fract(y / .11); vec3 st = mix(vec3(.2, .195, .185), vec3(.09, .1, .1), step(.6, hash(vec2(id, 72.)))) * (.75 + .5 * texture(uNoise, vec2(s, y) * .4).a); st *= mix(1., .7 + .5 * smoothstep(0., .35, rib), smoothstep(.05, .01, fw));
      c = shade(marked(st, vec2(s, y), id, .75, fw), normalize(N + vec3(0., (rib - .5) * .9 * smoothstep(.05, .01, fw), 0.)), vRel, occ * (.75 + .25 * smoothstep(3.2, 2.7, y)), sh);
    } else if (abs(x) < hx && y > .45 && y < 3.2) {
      float mull = abs(fract((x + hx) / (2. * hx) * floor(2. * hx / pane + .5)) - .5), door = step(abs(x - hx * .3 * sign(hash(vec2(id, 6.)) - .5)), .55);
      bool bar = mull > .5 - .03 / pane * 1.2 || abs(y - 2.55) < .035 || abs(x) > hx - .05 || y < .5 || y > 3.15;
      if (bar && fw < .3) c = shade(frame, N, vRel, occ, sh);
      else {
        float lit = mix(.085 + .1 * hash(vec2(id, 18.)), .34, uNight) * (hash(vec2(id, 8.)) < .88 ? 1. : .15);
        vec3 room = interior(vec3(x, y, 0.), vt, vec3(sw, 3.3, 5.), id, lit) * vec3(1., .88, .72);
        vec3 e = cityEnv(reflect(V, N), P, .5);
        c = room * .8 + e * fresnel(vt.z, .1) * 1.5; { vec2 bill = vec2(x, y) * vec2(1.1, .9), bi = floor(bill), bf = fract(bill) - .5; if (hash(bi + id * 3.) < .13 && y < 2.6) { vec2 half_ = vec2(.18, .24) + .1 * hash(bi + id); if (all(lessThan(abs(bf), half_))) c = shade(lin(.4 + .3 * cos(6.283 * (hash(bi + id * 7.) + vec3(0., .25, .5)))) * (.5 + .5 * step(.3, fract(bf.y * 9.))), N, vRel, occ * .8, sh * .7); } } // bills stuck to the glass
        c = mix(c, room * .5 + shade(vec3(.03), N, vRel, occ, sh), door * .25);
      }
    } else if (y >= 3.2 && y < 4.12 && abs(x) < sw * .5 - .1) {
      vec3 sign = lin(.42 + .24 * cos(6.283 * (hash(vec2(id, 11.)) + vec3(0., .2, .4)))) * .6; sign = mix(vec3(dot(sign, vec3(.3, .59, .11))), sign, .5) * .8; if (hash(vec2(id, 12.)) < .45) sign = frame * 1.4;
      c = shade(sign, N, vRel, occ, sh); glow = sign * uNight * .5;
    } else { vec3 st = y > 4.12 ? wall * 1.1 + .03 : mix(frame * 2., vec3(.3, .28, .25), step(.5, hash(vec2(seed, 2.)))); c = shade(st * (.8 + .4 * texture(uNoise, vec2(s, y) * .3).r), N, vRel, occ, sh); }
    o = vec4(fogged(c + glow, vRel), 1.); return;
  }

  // ---------- wall
  vec3 stone = brick ? mix(vec3(.42, .37, .3), wall * .55, step(.5, hash(vec2(seed, 21.)))) : wall * 1.12;
  vec3 c = wall; vec3 n = N; vec4 g = texture(uNoise, vec2(s + seed * 3., y) * .21), g2 = texture(uNoise, vec2(s, y + seed) * 1.7);
  if (brick) {
    vec2 q = vec2(s, y) / vec2(.215, .076); q.x += .5 * mod(floor(q.y), 2.); vec2 f = fract(q); vec2 id = floor(q);
    float soft = smoothstep(.036, .008, fw), m = max(smoothstep(.06, .02, min(f.x, 1. - f.x)), smoothstep(.16, .06, min(f.y, 1. - f.y)));
    c *= mix(1., .55 + .8 * hash(id + seed), soft); c = mix(c, vec3(.3, .27, .235), m * soft * .55); c *= mix(1., .9, 1. - soft);
    n = normalize(N + (T * (f.x - .5) + vec3(0., f.y - .5, 0.)) * m * soft * .35);
  } else if (style != 8 && style < 5) {
    vec2 q = vec2(s, y) / vec2(1.1, .52); q.x += .5 * mod(floor(q.y), 2.); vec2 f = min(fract(q), 1. - fract(q)) * vec2(1.1, .52);
    c *= 1. - .3 * smoothstep(.016, .006, min(f.x, f.y)) * near; c *= .92 + .16 * hash(floor(q));
  }
  c *= (.78 + .44 * g.r) * (.84 + .32 * g2.b); c *= mix(1., .78 + .44 * texture(uNoise, vec2(s, y) * 5.1).b, near);
  c *= 1. - .38 * smoothstep(.5, 0., y) * step(vTier.x, .5); { float t = texture(uNoise, vec2(s * .043 + seed, y * .051)).a; c = mix(c, vec3(dot(c, vec3(.36))) * 1.25, smoothstep(.56, .6, t) * .22); } // plaster that was mended in another tone
  { float low = texture(uNoise, vec2(s * .31 + seed, y * .09)).a, wet = texture(uNoise, vec2(s * .9 + seed, .3)).a; c *= 1. - .5 * smoothstep(1.1 * low + .15, 0., y) * step(vTier.x, .5); c *= 1. - .3 * smoothstep(.5, .72, wet) * smoothstep(vTier.y - 6., vTier.y - .8, y) * float(front); } // splashed from the pavement, streaked from the roof
  if (vTier.x < .5) { if (!front && hash(vec2(seed, 73.)) < .5 && style < 5) { vec3 coat = lin(hash(vec2(seed, 74.)) < .4 ? vec3(.42, .6, .58) : hash(vec2(seed, 75.)) < .5 ? vec3(.72, .62, .46) : vec3(.62, .38, .3)) * (.8 + .4 * g.r); float up = 3.4 + 2. * floor(3. * hash(vec2(seed, 76.))) + .1 * (g2.b - .5); c = mix(c, coat, smoothstep(.03, -.03, y - up) * smoothstep(.28, .42, g2.a * .5 + g.a * .5) * .85); } // a coat of paint, flaking
    if (!shop) c = marked(c, vec2(s, y), seed, front ? .1 : .5, fw); }
  if (brick && front) { // toothed stones at the corners and beside the windows
    float up = floor(y / .34), long_ = mod(up, 2.) < 1. ? .46 : .28, side = min(s, len - s); if (side < long_ && hash(vec2(seed, 51.)) < .6) { c = stone * (.8 + .35 * hash(vec2(up, seed))) * (.8 + .35 * g.r); c *= 1. - .5 * smoothstep(.02, .006, min(fract(y / .34), 1. - fract(y / .34)) * .34) * near; }
    if (win && !ground && hash(vec2(seed, 52.)) < .45) { float j = abs(a) - hw; if (j > 0. && j < long_ * .6 && b > s0 && b < s1) { c = stone * (.8 + .3 * hash(vec2(up, seed + bay))) * (.8 + .35 * g.r); c *= 1. - .5 * smoothstep(.02, .006, min(fract(y / .34), 1. - fract(y / .34)) * .34) * near; } }
  }
  if (ground && front && style != 8) { c = mix(c, stone, .75); c *= 1. - .35 * smoothstep(.03, .01, abs(fract(y / .5) - .5) * .5) * near; }
  float ah = abs(a);
  if (win && !ground) {
    if (style == 2) { if (ah > hw) { float cu = (ah - bw * .5) / (bw * .5 - hw); n = normalize(N + T * sign(a) * cu * .7); c *= 1.08; } else if (b < s0) c *= .86; }
    if (style == 4 && ah < hw + .05 && (b < s0 || b > s1)) c *= .7;
    if (style != 5 && style != 6) {
      if (b > s1 && b < s1 + .2 && ah < hw + .12) c = stone * (.85 + .3 * g.r);
      if (b < s0 && b > s0 - .13 && ah < hw + .1) c = stone * (.95 + .25 * g.r);
      if (b < s0 - .13 && b > s0 - .3 && ah < hw + .1) c *= .72;
      if (b < s0 - .13 && ah < hw + .16) c *= 1. - .5 * smoothstep(s0 - 1.7, s0 - .1, b) * smoothstep(.35, .7, texture(uNoise, vec2(s * 1.3, y * .06 + seed)).a) * smoothstep(hw - .25, hw + .06, ah); // rain runs off both ends of a sill
    }
    if (style == 5 && (b < s0 || b > s1)) c = wall * .95;
    if (style == 6) c = wall * .12;
  }
  if (style == 3 || style == 4) { if (row >= 0. && (row == 1. || row == rows - 1.) && b < .22) c = stone * 1.05; }
  if (y > vTier.y - TOP_H && style < 5 && front) {
    float t = (y - vTier.y + TOP_H) / TOP_H; vec3 cap = style <= 1 ? (hash(vec2(seed, 31.)) < .3 ? vec3(.09, .15, .12) : hash(vec2(seed, 32.)) < .5 ? vec3(.045, .035, .03) : stone) : stone;
    c = mix(c, cap, smoothstep(.12, .14, t)); if (style <= 2) c *= .75 + .4 * smoothstep(.1, .5, abs(fract(s / .55) - .5)) * step(.3, t) * step(t, .75) + .12;
  }
  float px = min(s, len - s) - .32, pipe = front && style < 5 && len > 7. ? smoothstep(.06 + fw, .06, abs(px)) : 0.; // a rain pipe beside the neighbour
  c *= 1. - .45 * smoothstep(.2, .05, abs(px - .07)) * step(.001, pipe + smoothstep(.2, .05, abs(px - .07))) * float(front && style < 5 && len > 7.);
  if (pipe > 0.) { c = mix(c, vec3(.05, .046, .04) * (1. + 1.6 * step(.97, fract(y / 2.4))), pipe); n = normalize(N + T * clamp(px / .06, -1., 1.) * 1.2); win = false; }
  vec3 col = shade(c, n, vRel, occ, sh); if (style == 6 || style == 5) col += cityEnv(reflect(V, N), P, 2.) * fresnel(vt.z, .03) * .4;

  // ---------- window, cut back into the wall
  if (win && s1 > s0) {
    vec2 h = vec2(bay + seed * 17., row + floor(vTier.x)); float r1 = hash(h), r2 = hash(h + 41.);
    float shut = style == 6 ? 0. : .5; vec3 frameC = mod(seed, 3.) < 1. ? vec3(.03) : mod(seed, 3.) < 2. ? vec3(.5, .49, .46) : vec3(.05, .06, .055);
    vec3 R = reflect(V, normalize(N + (vec3(r1, r2, r1) - .5) * (style == 6 ? .012 : .03)));
    float f0 = style == 6 ? .32 : style == 5 ? .16 : .08; vec3 tint = style == 6 ? mix(vec3(1.), wall * 1.8, .55) : vec3(1.);
    vec3 e = cityEnv(R, P, .6) * tint; float F = fresnel(vt.z, f0);
    vec3 dark = vec3(.018, .02, .024) + .05 * ambient(N) * step(.6, r2);
    float lit = step(1. - .42 * uNight, r1) * smoothstep(.15, .5, uNight); vec3 warm = mix(vec3(1., .66, .32), vec3(.85, .92, 1.), step(.75, r2) * step(3.5, float(style)));
    if (fw < .5) {
      vec2 q = vec2(a, b) + vt.xy * deep / vt.z; bool open = ah < hw && b > s0 && b < s1;
      if (open) {
        vec3 w;
        if (abs(q.x) < hw && q.y > s0 && q.y < s1) {
          vec2 L = q + lt.xy * deep / lt.z; float lits = (abs(L.x) < hw && L.y > s0 && L.y < s1) ? sh : 0.;
          float e1 = min(hw - abs(q.x), min(q.y - s0, s1 - q.y)), mid = (s0 + s1) * .5, fr = .055; bool bar = e1 < fr;
          if (style <= 1 || style == 3) bar = bar || abs(q.y - mid) < .03 || (mod(seed, 7.) < 3. && abs(q.x) < .014) || (mod(seed, 7.) < 1. && abs(abs(q.y - mid) - (s1 - s0) * .25) < .012);
          else if (style == 2 || style == 7) bar = bar || abs(q.x) < .03; else if (style == 4) bar = bar || abs(q.y - mid) < .03;
          if (style >= 5) bar = e1 < .02;
          vec3 fcol = shade(style >= 5 ? vec3(.06) : frameC, N, vRel, occ, lits);
          float drop = s1 - (s1 - s0) * (r2 < .38 ? r1 * .75 + .15 : 0.); vec3 inside = dark;
          if (style != 6 && q.y > drop) inside = shade(vec3(.52, .49, .42) * (.85 + .15 * step(.3, fract(q.y * 14.))), N, vRel, occ * .7, lits * .7);
          else if (style != 6 && r1 > .3) { float open = hw * (.3 + .5 * r2); inside = mix(inside, shade(vec3(.4, .385, .35) * (.82 + .18 * cos(q.x * 55.) * step(fw, .05)), N, vRel, occ * .55, lits * .6), smoothstep(open - fw, open + fw, abs(q.x))); } // curtains
          inside += warm * lit * (q.y > drop ? .5 : .85) * (.6 + .4 * smoothstep(s0, s1, q.y));
          vec3 gls = inside * (1. - F) + e * F; gls += uSunCol * lits * pow(max(dot(R, uSun), 0.), 700.) * 3.;
          w = mix(gls, fcol, bar ? smoothstep(.5, .1, fw) : 0.);
        } else {
          vec2 tt = (vec2(vt.x > 0. ? hw : -hw, vt.y > 0. ? s1 : s0) - vec2(a, b)) / vt.xy; bool side = tt.x < tt.y;
          vec3 rn = side ? -T * sign(vt.x) : vec3(0., -sign(vt.y), 0.); vec3 rb = side || vt.y > 0. ? c * .8 : stone;
          w = shade(rb, rn, vRel, occ * .75, vt.y < 0. && !side ? sh : sh * .6);
        }
        col = mix(col, w, 1.);
      }
    }
    if (fw > .22) { // far away the window grid becomes one tone
      float cover = clamp(2. * hw / bw, 0., 1.) * clamp((s1 - s0) / fh, 0., 1.);
      vec3 far = dark * (1. - F) + e * F + warm * lit * .8; vec3 flatc = mix(shade(c, N, vRel, occ, sh), far, cover * (style == 6 ? 1. : .85));
      col = mix(col, flatc, smoothstep(.22, .5, fw));
    }
  }
  o = vec4(fogged(col, vRel), 1.);
}`;

// ---------------------------------------------------------------- shadows

export const SOLID_DEPTH_VS = `${HEAD}${VERT_IO}${PLACE}out vec2 vUV; flat out int vMat;
void main(){ vec3 n; vec3 p = placed(n); vUV = aUV; vMat = int(aMat + .5); gl_Position = uVP * vec4(p, 1.);  if (vMat == 40) gl_Position = vec4(2., 2., 2., 1.); }`;
export const DEPTH_FS = `${HEAD}in vec2 vUV; flat in int vMat; uniform sampler2D uLeaf; uniform int uCut; void main(){ if (uCut == 1 && vMat != 9 && texture(uLeaf, vUV).a < .45) discard; }`;
export const WALL_DEPTH_VS = `${HEAD}layout(location=0) in vec3 aPos; uniform mat4 uVP; uniform vec3 uEye; out vec2 vUV; flat out int vMat; void main(){ vUV = vec2(0.); vMat = 0; gl_Position = uVP * vec4(aPos - uEye, 1.); }`;

/** A box drawn only to ask whether any of it would be seen. */
export const BOX_VS = `${HEAD}uniform mat4 uVP; uniform vec3 uLo, uHi; void main(){ int b = 1 << gl_VertexID; gl_Position = uVP * vec4(mix(uLo, uHi, vec3((0x287a & b) != 0, (0x02af & b) != 0, (0x31e3 & b) != 0)), 1.); }`;
export const BOX_FS = `${HEAD}void main(){}`;

// ---------------------------------------------------------------- sky and water

const SKY = `
uniform vec3 uZen, uHor, uGlow, uDisc; uniform float uCloud;
vec3 sky(vec3 d, bool disc){
  float y = max(d.y, 0.), s = max(dot(d, uSun), 0.);
  vec3 c = mix(uHor, uZen, 1. - exp(-y * 2.5)); c += uGlow * (pow(s, 3.) * .55 * exp(-y * 1.6) + pow(s, 24.) * .7 + pow(s, 200.) * 2.);
  if (d.y > .015) {
    vec2 p = d.xz / (d.y + .09); vec2 q = p * .055 + uTime * .00035;
    float w = texture(uNoise, q * .5).r, a = texture(uNoise, q + w * .06).r * .62 + texture(uNoise, q * 3.1 + w * .1).a * .27 + texture(uNoise, q * 9.).r * .11;
    float cov = smoothstep(uCloud, uCloud + .2, a) * mix(.5, 1., smoothstep(.42, .62, texture(uNoise, q * .23 + .3).a)); // a few banks of cloud, not a lid
    float lit = texture(uNoise, q + w * .06 + uSun.xz * .012).r * .62 + texture(uNoise, q * 3.1 + w * .1 + uSun.xz * .03).a * .38;
    float edge = clamp((a - lit) * 3.2 + .62, 0., 1.);
    vec3 cc = mix(uHor * .84 + uZen * .2, uSunCol * .2 + uHor * .9, edge) + uGlow * pow(s, 5.) * .6 * (1.3 - cov);
    c = mix(c, cc, cov * smoothstep(.03, .3, d.y) * .85);
  }
  c *= mix(vec3(.5, .57, .68), vec3(1.), smoothstep(-.5, .75, dot(d, uSun)) * (1. - uNight) + uNight); // slate blue with the sun behind you
  if (disc) { c += uDisc * smoothstep(.99985, .99995, dot(d, uSun)) * 30.; float st = step(.9985, hash(floor(d.xz / (d.y + .3) * 260.))) * uNight * step(.05, d.y); c += st * .35; }
  return c;
}`;
export const FULL_VS = `${HEAD}out vec2 vUV; void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); vUV = p * .5 + .5; gl_Position = vec4(p, .999999, 1.); }`;

export const SKY_FS = `${HEAD}${LIGHT}${SKY}in vec2 vUV; out vec4 o; uniform mat4 uInv;
void main(){ vec4 a = uInv * vec4(vUV * 2. - 1., 1., 1.); vec3 d = normalize(a.xyz / a.w); vec3 c = sky(d, true); if (d.y < .02) c = mix(c, env(normalize(vec3(d.x, .045, d.z)), 3.), smoothstep(.02, -.01, d.y)); o = vec4(c, 1.); }`;
export const ENV_FS = `${HEAD}
precision highp float; uniform sampler2D uNoise; uniform vec3 uSun, uSunCol; uniform float uTime, uNight; uniform vec3 uGround;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
${SKY}in vec2 vUV; out vec4 o;
void main(){ float a = (vUV.x - .5) * 6.2831853, e = (vUV.y - .5) * 3.14159265; vec3 d = vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e)); vec3 c = sky(vec3(d.x, max(d.y, .001), d.z), false); o = vec4(mix(uGround, c, smoothstep(-.06, .0, d.y)), 1.); }`;

export const WATER_FS = `${HEAD}${LIGHT}in vec3 vRel, vN, vCol, vTint, vLocal; in vec2 vUV; in vec4 vExtra; flat in int vMat; out vec4 o;
void main(){
  vec3 V = normalize(vRel), P = vRel + uEye; float d = length(vRel);
  vec2 p = P.xz; float t = uTime;
  vec3 a = texture(uNoise, p * .011 + t * vec2(.0021, .0013)).rga - .5, b = texture(uNoise, p * .047 - t * vec2(.004, .0052)).arg - .5, c = texture(uNoise, p * .19 + t * vec2(.011, -.008)).rag - .5;
  float fine = smoothstep(900., 60., d);
  vec3 N = normalize(vec3(a.x * .22 + b.x * .2 + c.x * .22 * fine, 1., a.z * .2 + b.y * .2 + c.y * .22 * fine));
  vec3 R = reflect(V, N); R.y = abs(R.y); float F = fresnel(max(-dot(V, N), 0.), .03);
  vec3 deep = vec3(.018, .045, .055) * (ambient(vec3(0., 1., 0.)) * 1.4 + uSunCol * .25); float sh = shadowAt(vRel, vec3(0., 1., 0.));
  vec3 col = deep * (.8 + .5 * a.y) + env(R, 1.5) * F;
  col += uSunCol * pow(max(dot(R, uSun), 0.), 220.) * 1.6 * sh;
  col += vec3(.5) * smoothstep(.31, .36, b.x + c.y * .5) * .12 * (ambient(vec3(0., 1., 0.)));
  o = vec4(fogged(col, vRel), 1.);
}`;

/** Steam from under the street: one upright sheet that turns to the eye. */
export const STEAM_VS = `${HEAD}uniform mat4 uVP; uniform vec4 uAt; out vec2 vUV; out vec3 vRel;
void main(){ vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1); vec2 side = normalize(vec2(-uAt.z, uAt.x)); vRel = uAt.xyz + vec3(side.x, 0., side.y) * (q.x - .5) * uAt.w * .9 + vec3(0., q.y * uAt.w, 0.); vUV = q; gl_Position = uVP * vec4(vRel, 1.); }`;
export const STEAM_FS = `${HEAD}${LIGHT}in vec2 vUV; in vec3 vRel; out vec4 o; uniform float uSeed;
void main(){
  float y = vUV.y, t = uTime * .11 + uSeed; vec4 a = texture(uNoise, vec2(vUV.x * .16 + uSeed, y * .15 - t)), b = texture(uNoise, vec2(vUV.x * .37 - uSeed, y * .31 - t * 1.7));
  float x = vUV.x - .5 + (a.r - .5) * .5 * y - .12 * y * y, wide = .035 + .33 * pow(y, .75);
  float k = smoothstep(wide, wide * .1, abs(x)) * smoothstep(.22, .75, a.r * .55 + b.a * .45 + .16 * (1. - y)) * smoothstep(1., .25, y) * smoothstep(0., .03, y);
  k *= .78 * smoothstep(.8, 4., length(vRel)) * smoothstep(0., .12, min(vUV.x, 1. - vUV.x));
  vec3 c = vec3(.82) * (ambient(vec3(0., 1., 0.)) * 1.1 + uSunCol * .16 * (.6 + .8 * b.a)) + lampLight(vRel, vec3(0., 1., 0.)) * .5;
  o = vec4(fogged(c, vRel) * k, k);
}`;

// ---------------------------------------------------------------- after the frame

export const AO_FS = `${HEAD}in vec2 vUV; out vec4 o; uniform sampler2D uDepth; uniform mat4 uProjInv; uniform vec2 uSize; uniform float uScale, uReach;
vec3 pos(vec2 uv){ vec4 q = uProjInv * vec4(uv * 2. - 1., textureLod(uDepth, uv, 0.).r * 2. - 1., 1.); return q.xyz / q.w; }
void main(){
  vec3 p = pos(vUV); if (-p.z > uReach) { o = vec4(1., 0., 0., 1.); return; }
  vec2 e = 1. / uSize; vec3 r = pos(vUV + vec2(e.x, 0.)) - p, l = p - pos(vUV - vec2(e.x, 0.)), u = pos(vUV + vec2(0., e.y)) - p, d = p - pos(vUV - vec2(0., e.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float rnd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.283, sum = 0.;
  float world = clamp(-p.z * .08, .42, 2.6), rad = min(world * uScale / -p.z, .16);
  for (int i = 0; i < 12; i++) {
    float a = rnd + float(i) * 2.399963, k = sqrt((float(i) + .5) / 12.); vec2 off = vec2(cos(a), sin(a) * uSize.x / uSize.y) * k * rad;
    vec3 v = pos(vUV + off) - p; float dd = dot(v, v), nd = dot(n, v) - .012 - .0016 * -p.z;
    sum += max(nd, 0.) / (sqrt(dd) + .001) * smoothstep(world * world * 2.2, 0., dd);
  }
  o = vec4(clamp(1. - sum / 12. * 2.7, 0., 1.), -p.z / 500., 0., 1.);
}`;
export const BLUR_FS = `${HEAD}in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep;
void main(){ vec2 c = texture(uTex, vUV).rg; float s = 0., w = 0.; for (int i = -3; i <= 3; i++) { vec2 t = texture(uTex, vUV + uStep * float(i)).rg; float k = exp(-abs(t.g - c.g) / (.002 + c.g * .06)) * (4. - abs(float(i))); s += t.r * k; w += k; } o = vec4(s / w, c.g, 0., 1.); }`;
export const DOWN_FS = `${HEAD}in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep; uniform float uCut;
void main(){ vec3 c = vec3(0.); for (int i = 0; i < 4; i++) c += min(texture(uTex, vUV + uStep * vec2(i % 2 == 0 ? -1. : 1., i < 2 ? -1. : 1.)).rgb, vec3(12.)); c *= .25; float l = max(c.r, max(c.g, c.b)); if (uCut > 0.) c *= smoothstep(uCut, uCut * 2.5, l); o = vec4(c, 1.); }`;
export const FINAL_FS = `${HEAD}in vec2 vUV; out vec4 o; uniform sampler2D uTex, uAO, uB0, uB1, uB2, uDepth, uFar; uniform float uExposure, uShade, uTime, uNight, uBlur, uNear; uniform vec2 uSize; uniform mat4 uBack;
float lum(vec3 c){ return dot(c, vec3(.3, .59, .11)); }
vec3 film(vec3 x){ x = max(x - .004, 0.); return pow((x * (6.2 * x + .5)) / (x * (6.2 * x + 1.7) + .06), vec3(1.)); } // already in display values
void main(){
  vec2 px = 1. / uSize; vec3 c = texture(uTex, vUV).rgb; float far = texture(uFar, vUV).r;
  float l0 = lum(c), soft = (lum(texture(uTex, vUV + vec2(px.x, 0.)).rgb) + lum(texture(uTex, vUV - vec2(px.x, 0.)).rgb) + lum(texture(uTex, vUV + vec2(0., px.y)).rgb) + lum(texture(uTex, vUV - vec2(0., px.y)).rgb)) * .25;
  c *= clamp(1. + ${fl(K.sharpen)} * (l0 - soft) / (l0 + soft + .02), .9, 1.1);
  float hand = uNear / 1.5; // the bars and the hands move with the eye and stay sharp
  if (uBlur > 0. && 1. - far < hand) {
    vec4 q = uBack * vec4(vUV * 2. - 1., far * 2. - 1., 1.); vec2 v = (vUV - (q.xy / q.w * .5 + .5)) * uBlur; float n = length(v * uSize);
    if (n > 1.) { v *= min(1., 26. / n); float w = 1., j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) - .5; for (int i = 0; i < 5; i++) { vec2 u = vUV - v * ((float(i) + 1. + j) / 5.5); if (1. - texture(uFar, u).r < hand) { c += texture(uTex, u).rgb; w += 1.; } } c /= w; }
  }
  float ao = texture(uAO, vUV).r; c *= mix(1., mix(${fl(K.occlusionFloor)}, 1., ao), uShade);
  vec3 halo = texture(uB0, vUV).rgb * .5 + texture(uB1, vUV).rgb + texture(uB2, vUV).rgb * 1.5; c += halo * mix(${vec(K.bloomDay)}, ${vec(K.bloomNight)}, uNight);
  float seen = lum(textureLod(uDepth, vec2(.5, .45), 12.).rgb); // the average of the picture: eyes adapt to shade
  c *= uExposure * clamp(pow(${fl(E.grey)} / max(seen, .02), ${fl(E.adapt)}), ${fl(E.min)}, mix(${fl(E.maxDay)}, ${fl(E.maxNight)}, uNight)); vec2 q = vUV - .5; c *= 1. - dot(q, q) * ${fl(K.vignette)};
  c = film(c * ${fl(K.gain)}); float l = lum(c), t = mix(l, l * l * (3. - 2. * l), ${fl(K.contrast)}); c *= t / max(l, .001); l = t; c = mix(vec3(l), c, ${fl(K.saturation)} - ${fl(K.shadeFade)} * smoothstep(.2, .0, l));
  c += (${vec(K.tintShade)} * smoothstep(0., .06, l) + ${vec(K.tintLight)} * smoothstep(.2, .55, l) * smoothstep(1.02, .7, l)) * (1. - uNight); // warm film: olive shade, cream light
  c += (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)) + fract(uTime))) - .5) * ${fl(K.grain)} * (1. - l);
  o = vec4(c, 1.);
}`;
