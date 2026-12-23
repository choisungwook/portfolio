// The design system must stay true: every rule points at code that exists, and every part keeps the rules.
import './stub-gl.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import T from '../src/design/tokens.json' with { type: 'json' };
import { M, Builder } from '../src/js/mesh.js';
import { daylight } from '../src/js/render.js';
import { STYLE, PLACES } from '../src/js/city.js';
import { PARTS } from '../src/js/parts.js';
import { inspect, problems, picture, differs } from '../src/js/check.js';

const src = new URL('../src/', import.meta.url), read = (f) => readFileSync(new URL(f, src), 'utf8'), lines = (f) => read(`design/${f}`).trim().split('\n').map((l) => JSON.parse(l));
const rules = lines('rules.jsonl'), parts = lines('parts.jsonl'), code = readdirSync(new URL('js/', src)).filter((f) => f.endsWith('.js'));

test('every rule is complete and points at tokens and code that exist', () => {
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length, 'two rules share an id');
  for (const r of rules) {
    for (const k of ['id', 'area', 'rule', 'why']) assert.ok(r[k], `${r.id}: no ${k}`);
    assert.ok(['must', 'should'].includes(r.level) && ['part', 'picture', 'test', 'eye'].includes(r.check), r.id);
    for (const t of r.tokens) assert.ok(t.split('.').reduce((o, k) => o?.[k], T) !== undefined, `${r.id}: no token ${t}`);
  }
  for (const [id, where] of [...rules.flatMap((r) => r.code.map((c) => [r.id, c])), ...parts.map((p) => [p.id, p.code])]) { const [f, name] = where.split('#'); assert.match(read(`js/${f}`), new RegExp(`\\b${name}\\b`), `${id}: ${where}`); }
  for (const id of read('js/check.js').matchAll(/say\('([a-z-]+)'/g)) assert.ok(rules.some((r) => r.id === id[1] && r.check === 'part'), `${id[1]} is checked but is not a rule`);
});

test('every part is listed, can be built and keeps the rules', () => {
  assert.deepEqual(parts.map((p) => p.id).sort(), Object.keys(PARTS).sort());
  for (const p of parts) assert.deepEqual(problems(p, PARTS[p.id]()), [], p.id);
  for (const p of parts) for (let seed = 1; seed < 7; seed++) assert.deepEqual(problems(p, PARTS[p.id](seed)).filter((t) => !t.startsWith('shape-real-size')), [], `${p.id}, seed ${seed}`); // sizes are listed for one seed
});

test('the checker finds a bad part', () => {
  const b = new Builder(64).color('ff0000', M.PAINT).box(0, 2, 0, 1, 1, 1).color('ffffff', M.STONE).box(0, 3, 0, 1, 1, 1);
  const ids = problems({ size: [1, 1, 1], maxTriangles: 4, materials: ['PAINT'] }, b).map((t) => t.split(':')[0]);
  assert.deepEqual([...new Set(ids)].sort(), ['budget-part', 'colour-muted', 'colour-no-pure', 'shape-on-ground', 'shape-real-size', 'surface-named']);
  assert.deepEqual(inspect(b).size, [1, 2, 1]);
});

test('tokens that depend on each other agree', () => {
  assert.equal(Object.keys(T.walls).length, Object.keys(STYLE).length, 'one wall per style, in the order of STYLE');
  for (const k of ['top', 'legs', 'hair', 'bag', 'shoes']) assert.ok(Math.abs(T.clothes[k].reduce((a, w) => a + w.share, 0) - 1) < 1e-9, `shares of ${k} do not add up to 1`);
  assert.equal(new Set(Object.values(T.materials).map((m) => m.id)).size, Object.keys(T.materials).length, 'two materials share a number');
  const grey = (c) => { const v = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v) < 25; };
  for (const list of [T.carPaint.parked, T.carPaint.moving]) assert.ok(list.filter(grey).length / list.length >= 0.5, 'most cars are grey, black, silver or cream');
  const css = read('style.css').replace(/\s/g, ''); for (const [k, v] of Object.entries(T.ui)) if (k !== 'about') assert.ok(css.includes(v.replace(/\s/g, '')), `style.css does not use ui.${k}`);
});

test('the eye is a rider\'s: at head height, looking slightly down', () => { const { height, pitch } = T.lens.bars; assert.ok(height > 1.4 && height < 1.85 && pitch < -0.1 && pitch > -0.5, `${height} m, ${pitch}`); });

test('the ride starts under a low sun', () => { const { el } = daylight(T.time.startHour); assert.ok(el > 12 && el < 35, `the sun stands at ${el} degrees`); });

test('the pictures on record keep the light rules', () => {
  for (const p of lines('pictures.jsonl')) assert.ok(p.warmShade < p.warmLight && p.dark > 0.01 && p.burnt < 0.005, `${p.place}: shade is cooler than light, not black, and nothing is burnt`);
});

test('nothing seen is random or comes from outside', () => {
  for (const f of code) { const s = read(`js/${f}`); assert.ok(!/https?:\/\/|new Image|new Audio\(|\.(jpe?g|webp|glb|gltf|obj|hdr|mp3|ogg|wav)['"`]/.test(s), f); if (f !== 'sound.js') assert.ok(!/Math\.random\(/.test(s), f); }
});

test('a picture is measured', () => {
  const px = new Uint8Array(400); for (let i = 0; i < 100; i++) px.set(i < 50 ? [40, 38, 36, 255] : [200, 180, 150, 255], i * 4);
  const s = picture(px); assert.ok(s.warmLight > s.warmShade && s.dark < 0.2 && s.bright > 0.6, JSON.stringify(s));
  assert.deepEqual(differs(s, { ...s, place: 'x' }, 0.02), []); assert.equal(differs(s, { ...s, bright: s.bright + 0.1 }, 0.02).length, 1);
  assert.deepEqual(lines('pictures.jsonl').map((l) => l.place), PLACES.map((p) => p.hood));
});
