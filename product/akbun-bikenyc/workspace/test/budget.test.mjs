// Too many triangles in one frame once froze a whole computer, so the count is part of the contract.
import './stub-gl.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { gl } from './stub-gl.mjs';
import { buildCity, crossing, facing } from '../src/js/plan.js';
import { PLACES } from '../src/js/city.js';
import { createGL } from '../src/js/gl.js';
import { Renderer } from '../src/js/render.js';
import { Scene } from '../src/js/scene.js';
import { Detail } from '../src/js/detail.js';
import { Traffic } from '../src/js/traffic.js';
import { Ride } from '../src/js/ride.js';
import { BikeView } from '../src/js/view.js';
import { NamePlates } from '../src/js/textures.js';
import T from '../src/design/tokens.json' with { type: 'json' };

const LIMIT = T.budget.streetTriangles, city = buildCity(), R = new Renderer(gl, 'Standard'), scene = new Scene(gl, city), detail = new Detail(gl, city, R.names), traffic = new Traffic(gl, city, detail), ride = new Ride(city), view = new BikeView(gl);
R.resize(640, 360); traffic.count(36, 140);

function frame(cam, altitude) {
  detail.fill(cam.eye, () => traffic.fillCars(cam.eye)); traffic.fillPeople();
  R.frame({ ...cam, near: 0.15, far: 24000, time: 1, altitude, walls: scene.walls, statics: [...scene.statics, ...detail.statics], things: detail.things, people: traffic.drawn, rel: view.parts(ride, cam.eye, true), leaves: scene.trees(cam.eye), waters: scene.waters, lamps: [] });
  return R.stats;
}

test('every starting place stays inside the triangle budget', () => {
  for (const p of PLACES) {
    const n = crossing(city, p.a, p.b), yaw = facing(city, n, p.face); ride.place(n.x, n.z, yaw); traffic.hood = p.hood;
    const eye = [n.x, 1.6, n.z]; detail.update(eye, R.q.detail, 1e9); traffic.update(eye, 1 / 60, 0, ride);
    for (const turn of [0, Math.PI]) {
      ride.yaw = yaw + turn; const { tris, shadow, draws } = frame(view.camera(ride, 'bars', 1, false, () => false), 1.6);
      if (process.env.SHOW) console.log(p.hood.padEnd(20), (tris / 1e6).toFixed(2), 'M', (shadow / 1e6).toFixed(2), 'M shadow', draws, 'draws, detail', (detail.statics.reduce((a, d) => a + d.tris, 0) / 1e3) | 0, 'k');
      assert.ok(tris < LIMIT, `${p.hood}: ${tris}`);
    }
  }
});

test('flat values come from the first corner, without which Safari copies the index buffers', () => {
  let said = 0; createGL({ getContext: () => ({ getExtension: () => ({ FIRST_VERTEX_CONVENTION_WEBGL: 7, provokingVertexWEBGL(v) { said = v; } }) }) }); assert.equal(said, 7);
});

test('the city goes to the card in small pieces, and the corners of a triangle agree on every flat value', () => {
  let stride = 0, bytes = null, largest = 0, triangles = 0, bad = 0; const FLAT = { 28: [[15, 16]], 36: [[20, 34]] }; // where the flat values stand: the material of a mesh; heights, colour, style and direction of a wall
  const card = new Proxy({ canvas: {}, ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2 }, { get: (t, k) => t[k] ?? (k === 'vertexAttribPointer' ? (_i, _n, _t, _norm, s) => { stride = s; } : k === 'bufferData' ? (kind, d) => {
    largest = Math.max(largest, d.byteLength); if (kind === 1) { bytes = d; return; }
    for (let i = 0; i < d.length; i += 3) { triangles++; for (const [from, to] of FLAT[stride]) for (let o = from; o < to; o++) if (bytes[d[i] * stride + o] !== bytes[d[i + 2] * stride + o]) { bad++; break; } }
  } : gl[k]) });
  const scene = new Scene(card, city), near = new Detail(card, city, R.names), n = city.nodes[Math.floor(city.nodes.length / 2)]; near.update([n.x, 1.6, n.z], 90, 1e9);
  assert.ok(triangles > 2e6 && scene.walls.length > 10, `${triangles} triangles, ${scene.walls.length} parts`); assert.equal(bad, 0); assert.ok(largest < 16e6, `${largest} bytes at once`);
});

test('the map view stays inside the budget too', () => {
  for (const [x, y, z, yaw, pitch] of [[-900, 300, -700, 2.6, -0.5], [0, 1500, 2500, 0, -0.7], [0, 3000, 3600, 0, -0.6]]) {
    detail.update([x, y, z], R.q.detail, 1e9); const { tris } = frame(view.pose([x, y, z], yaw, pitch, 0, 1), y);
    if (process.env.SHOW) console.log('map', y, (tris / 1e6).toFixed(2), 'M'); assert.ok(tris < T.budget.mapTriangles, `${y} m: ${tris}`);
  }
});

test('a camera that is not a number draws nothing', () => {
  R.stats.tris = 1; const { tris } = frame(view.pose([NaN, 2, 0], 0, 0, 0, 1), 2); assert.equal(tris, 0);
});

test('a block built in small steps is the same block, and a ride never waits for a whole one', () => {
  const at = city.nodes[Math.floor(city.nodes.length / 2)], eye = [at.x, 1.6, at.z], sizes = (d) => [...d.live].map(([id, l]) => `${id}:${l.tris}`).sort();
  detail.update([eye[0], 100, eye[2]], 0); detail.update(eye, 90, 1e9); const whole = sizes(detail);
  detail.update([eye[0], 100, eye[2]], 0); let calls = 0; do { detail.update(eye, 90, 0.01); calls++; } while ((detail.waiting || detail.job) && calls < 1e5);
  assert.deepEqual(sizes(detail), whole); assert.ok(calls > whole.length * 3, `${calls} steps for ${whole.length} blocks`);
});

test('no two streets in use share a name plate, though the city has more names than plates', () => {
  const plates = new NamePlates(gl), all = [...new Set(city.roads.map((r) => r.name))], at = (n) => plates.uv(n).join();
  assert.ok(all.length > 204);
  for (let i = 0; i < all.length; i++) { at('Broadway'); at(all[i]); const last = [...new Set([all[0], ...all.slice(Math.max(0, i - 150), i + 1), 'Broadway'])].slice(1); assert.equal(new Set(last.map(at)).size, last.length, all[i]); }
  assert.equal(at(all[0]), at(all[0])); const owners = new Map([...plates.map].map(([n, i]) => [i, n])); assert.equal(owners.size, plates.map.size, 'a plate has two owners');
});
