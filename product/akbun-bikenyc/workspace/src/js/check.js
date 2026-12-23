// Measures a part or a picture and says what breaks the design rules. Touches neither the page nor the graphics card.
import { M } from './mesh.js';

const NAME = Object.fromEntries(Object.entries(M).map(([k, v]) => [v, k]));
const LETTERED = new Set(['SIGN', 'SCREEN', 'STREETSIGN', 'GAUGE', 'SIGNAL', 'GLOW', 'LAMP', 'HEAD', 'TAIL', 'GRILLE', 'SHADE', 'TINT']); // their colour comes from elsewhere
const round = (v) => +v.toFixed(2);

/** What a mesh is made of: size across, up and along, lowest point, triangles, materials, and the colours it uses. */
export function inspect(b) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], materials = new Set(), colors = new Map(); let bad = 0;
  for (let i = 0; i < b.vc; i++) {
    const o = i * 7, q = i * 28, m = b.u8[q + 15], name = NAME[m] ?? `unknown ${m}`; materials.add(name);
    if (![0, 1, 2].every((k) => Number.isFinite(b.f[o + k]))) bad++;
    if (name !== 'SHADE') for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.f[o + k]); hi[k] = Math.max(hi[k], b.f[o + k]); }
    if (!LETTERED.has(name) && !(m >= 20 && m <= 25)) { const c = [...b.u8.subarray(q + 16, q + 19)]; colors.set(`${name} ${c}`, { name, c }); }
  }
  return { size: hi.map((v, k) => round(v - lo[k])), low: round(lo[1]), triangles: b.ic / 3, materials: [...materials].sort(), colors: [...colors.values()], bad };
}

/** Everything wrong with a part. spec: a line of parts.jsonl. An empty list means it fits. */
export function problems(spec, b) {
  const s = inspect(b), out = [], say = (id, text) => out.push(`${id}: ${text}`);
  if (s.bad) say('shape-finite', `${s.bad} points are not numbers`);
  s.size.forEach((v, k) => { if (Math.abs(v - spec.size[k]) > Math.max(0.03, spec.size[k] * 0.04)) say('shape-real-size', `${['width', 'height', 'length'][k]} is ${v} m, not ${spec.size[k]} m`); });
  if (!spec.hangs && Math.abs(s.low) > 0.1) say('shape-on-ground', `lowest point is ${s.low} m from the ground`);
  if (s.triangles > spec.maxTriangles) say('budget-part', `${s.triangles} triangles, more than ${spec.maxTriangles}`);
  for (const m of s.materials) if (!spec.materials.includes(m)) say('surface-named', `uses ${m}, which the part does not list`);
  for (const { name, c } of spec.colourIsCode ? [] : s.colors) { // the crown of a tree keeps random numbers there
    const hi = Math.max(...c), lo = Math.min(...c);
    if (lo > 242) say('colour-no-pure', `${name} is almost pure white (${c})`);
    if (hi < 5) say('colour-no-pure', `${name} is pure black (${c})`);
    if (!spec.accent && hi > 110 && (hi - lo) / hi > 0.72) say('colour-muted', `${name} is too strong a colour (${c}); only accents may be`);
  }
  return out;
}

/** Brightness and colour of a finished picture, from its RGBA bytes: 0 is black, 1 is white. */
export function picture(px) {
  const n = px.length / 4, l = new Float32Array(n); let warmLight = 0, warmShade = 0, light = 0, shade = 0, chroma = 0, white = 0;
  for (let i = 0; i < n; i++) l[i] = (px[i * 4] * 0.3 + px[i * 4 + 1] * 0.59 + px[i * 4 + 2] * 0.11) / 255;
  const sorted = l.slice().sort(), at = (q) => sorted[Math.min(n - 1, Math.floor(q * n))], mid = at(0.5);
  for (let i = 0; i < n; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], w = (r - b) / 255; chroma += (Math.max(r, g, b) - Math.min(r, g, b)) / 255; if (Math.min(r, g, b) > 250) white++;
    if (l[i] >= mid) { warmLight += w; light++; } else { warmShade += w; shade++; }
  }
  return { dark: +at(0.05).toFixed(3), middle: +mid.toFixed(3), bright: +at(0.95).toFixed(3), warmLight: +(warmLight / (light || 1)).toFixed(3), warmShade: +(warmShade / (shade || 1)).toFixed(3), colour: +(chroma / n).toFixed(3), burnt: +(white / n).toFixed(4) };
}
/** Which numbers of a picture differ from the ones on record by more than `room`. */
export const differs = (now, was, room) => Object.keys(was).filter((k) => typeof was[k] === 'number' && Math.abs(now[k] - was[k]) > room).map((k) => `${k} is ${now[k]}, was ${was[k]}`);
