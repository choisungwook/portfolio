// The design system as a page: every part under the real light, the colours and the rules. Reads the same files as the ride.
import { createGL, uploadMesh, Instances } from './gl.js';
import { Renderer } from './render.js';
import { Builder, M } from './mesh.js';
import { KERB } from './world.js';
import { PARTS } from './parts.js';
import { KINDS } from './detail.js';
import { rgb } from './plan.js';
import { inspect, problems } from './check.js';
import { clamp } from './math.js';
import T from '../design/tokens.json' with { type: 'json' };

const $ = (q) => document.querySelector(q), el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const lines = async (f) => (await (await fetch(`design/${f}`)).text()).trim().split('\n').map((l) => JSON.parse(l)), query = new URLSearchParams(location.search);
const [parts, rules] = await Promise.all([lines('parts.jsonl'), lines('rules.jsonl')]), canvas = $('#view'), gl = createGL(canvas), R = gl && new Renderer(gl, 'High');
const ground = new Builder(64), S = { eye: [0, 1.6, -6], yaw: 0.5, pitch: -0.12, far: 6, things: [], people: [], rel: [], leaves: [] };
// A road, a kerb and a pavement, so that a part is seen where it belongs.
ground.color([0.35, 0.5, 0], M.ASPHALT).quad([-60, 0, 0], [60, 0, 0], [60, 0, -60], [-60, 0, -60], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 0]);
ground.color('b0aca2', M.SIDEWALK).quad([-60, KERB, 60], [60, KERB, 60], [60, KERB, 0], [-60, KERB, 0], [-60, 60, 60, 60, 60, 0, -60, 0], [0, 1, 0]);
ground.color('a8a49a', M.CURB).quad([-60, 0, 0], [-60, KERB, 0], [60, KERB, 0], [60, 0, 0], [-60, 0, -60, 1, 60, 1, 60, 0], [0, 0, -1]);
const street = gl && [{ mesh: uploadMesh(gl, ground), box: [-60, 0, -60, 60, 1, 60] }];

/** Put one part on the street. People stand in a row, to show how a seed changes them. */
function show(spec) {
  const b = PARTS[spec.id](), s = inspect(b), wrong = problems(spec, b), road = spec.stands === 'road', y = spec.stands === 'pavement' ? KERB : 0, i = new Instances(uploadMesh(gl, b, true), 8), person = spec.id.startsWith('person');
  let x = 0, z = 0; for (let k = 0; k < b.vc; k++) { x += b.f[k * 7] / b.vc; z += b.f[k * 7 + 2] / b.vc; }
  const kind = KINDS.indexOf(spec.id.replace('car-', '')), tint = rgb(kind === 2 ? T.carPaint.van : T.carPaint.parked[5]), at = road ? -2.6 : 2.2;
  for (const k of person ? [-2, -1, 0, 1, 2] : [0]) i.place(k * 1.1 - x, y, at - z, person ? 0.4 * k : 0, 1, 1, ...tint, 0, 0, person ? 0.13 + 0.17 * (k + 2) : 0, 0);
  i.upload(gl); for (const o of [...S.things, ...S.people, ...S.leaves]) o.mesh.free(); const it = { mesh: i.mesh, lod: 0 };
  S.things = person || spec.id === 'tree' ? [] : [it]; S.people = person ? [it] : []; S.leaves = spec.id === 'tree' ? [it] : [];
  S.mid = [0, y + s.low + s.size[1] / 2, at]; S.far = Math.max(person ? 3.4 : 0.8, Math.hypot(...s.size) * 1.15) / Math.min(1, canvas.clientWidth / canvas.clientHeight / 1.2); S.yaw = 0.55; S.pitch = -0.14;
  const row = (k, v) => [el('dt', { textContent: k }), el('dd', { textContent: v })];
  $('#about').replaceChildren(el('h1', { textContent: spec.id }), el('p', { textContent: spec.use }), el('div', { id: 'fit', className: wrong.length ? 'bad' : '', textContent: wrong.length ? wrong.join('. ') : 'Fits the rules that a machine can check' }),
    el('dl', {}, ...row('Must', spec.must), ...row('Wear', spec.wear), ...row('Size', s.size.join(' × ') + ' m'), ...row('Triangles', `${s.triangles} of ${spec.maxTriangles}`), ...row('Stands on', spec.stands), ...row('Materials', s.materials.join(', ')), ...row('Code', `js/${spec.code}`)));
}
function draw() {
  R.resize(canvas.clientWidth, canvas.clientHeight); const cp = Math.cos(S.pitch), fwd = [Math.sin(S.yaw) * cp, Math.sin(S.pitch), Math.cos(S.yaw) * cp], eye = S.mid.map((v, i) => v - fwd[i] * S.far); eye[1] = Math.max(eye[1], KERB + 0.12);
  R.frame({ eye, fwd, up: [0, 1, 0], fov: 0.72, near: 0.05, far: 4000, time: 1, altitude: 2, walls: { vao: null, chunks: [] }, statics: street, things: S.things, people: S.people, rel: [], leaves: S.leaves, waters: [], lamps: [[S.mid[0] - 3, 6, S.mid[2] - 2, 26]] });
}
let queued = 0; const redraw = () => { queued ||= requestAnimationFrame(() => { queued = 0; draw(); }); }; // only when something changed

const swatch = (name, css) => { const i = el('i'); i.style.background = css; return el('div', {}, i, name); }, hex = (c) => `#${c}`, fromLight = (c) => `rgb(${c.map((v) => Math.round(255 * clamp(v) ** (1 / 2.2)))})`;
const sheets = {
  Colours: () => [['Ground', Object.entries(T.ground).filter(([, v]) => Array.isArray(v)).map(([k, v]) => swatch(k, fromLight(v)))], ...Object.entries(T.walls).filter(([, w]) => w.colors.length).map(([k, w]) => [`Walls, ${k}`, w.colors.map((c) => swatch(c, hex(c)))]),
    ['Car paint', [...new Set(T.carPaint.parked), T.carPaint.taxi, T.carPaint.van].map((c) => swatch(c, hex(c)))], ['Street', Object.entries(T.street).filter(([k]) => k !== 'about').flatMap(([k, v]) => [v].flat().map((c) => swatch(`${k} ${c}`, hex(c))))],
    ...['top', 'legs', 'hair', 'shoes', 'bag'].map((k) => [`Clothes, ${k}`, T.clothes[k].map((w) => swatch(`${Math.round(w.share * 100)} percent`, fromLight(w.color)))])].flatMap(([t, list]) => [el('h2', { textContent: t }), el('div', { className: 'swatches' }, ...list)]),
  Materials: () => Object.entries(T.materials).map(([k, m]) => el('article', {}, el('strong', { textContent: k }), el('p', { textContent: m.use }), ...(m.paints ? [el('p', { textContent: `Paints by itself: ${m.paints}` })] : []), el('small', { textContent: `Number ${m.id}, reflection ${m.reflect}, roughness ${m.rough}` }))),
  Rules: () => [...new Set(rules.map((r) => r.area))].flatMap((a) => [el('h2', { textContent: a[0].toUpperCase() + a.slice(1) }), ...rules.filter((r) => r.area === a).map((r) => el('article', {}, el('strong', { textContent: r.id }), el('p', { textContent: r.rule }), el('p', {}, el('small', { textContent: `${r.why} Checked by ${{ part: 'the part checker', picture: 'the numbers of a picture', test: 'a test', eye: 'looking' }[r.check]}.` }))))]),
};
function open(name) {
  const sheet = sheets[name]; $('#sheet').hidden = !sheet; canvas.hidden = $('#hour').hidden = !!sheet; canvas.style.display = sheet ? 'none' : ''; $('#hour').style.display = sheet ? 'none' : ''; $('#about').hidden = !!sheet;
  for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-current', b.textContent === name);
  if (sheet) { $('#sheet').replaceChildren(...sheet()); $('main').scrollTop = 0; } else if (gl) { show(parts.find((p) => p.id === name)); redraw(); }
  history.replaceState(null, '', `?part=${name}`);
}
const nav = $('nav'), group = (title, names) => nav.append(el('h2', { textContent: title }), ...names.map((n) => el('button', { textContent: n, onclick: () => open(n) })));
group('Reference', Object.keys(sheets)); group('Parts', parts.map((p) => p.id));
const slider = $('#hour input'), hour = (h) => { slider.value = h; const min = Math.round(h * 60); $('#hour output').textContent = `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`; R?.hour(h); if (gl && S.mid) redraw(); };
slider.oninput = () => hour(+slider.value); hour(+(query.get('hour') ?? T.time.startHour));
canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
canvas.onpointermove = (e) => { if (!e.buttons) return; S.yaw += e.movementX * 0.008; S.pitch = clamp(S.pitch - e.movementY * 0.006, -1.4, 0.3); redraw(); };
canvas.onwheel = (e) => { e.preventDefault(); S.far = clamp(S.far * Math.exp(e.deltaY * 0.001), 0.4, 40); redraw(); };
new ResizeObserver(() => { if (S.mid) redraw(); }).observe(canvas);
open([...Object.keys(sheets), ...parts.map((p) => p.id)].includes(query.get('part')) ? query.get('part') : gl ? 'car-sedan' : 'Rules');
window.design = { S, open, draw, parts, rules, look: () => { draw(); return gl.getError(); } };
