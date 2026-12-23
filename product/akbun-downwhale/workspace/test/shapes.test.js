import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/js/shaders.js';
import * as M from '../src/js/meshes.js';
import { VERTEX_BYTES } from '../src/js/gl.js';
import { Rider, gullMesh, gullPose, penguinMesh, penguinPose, riderMesh, trimMesh } from '../src/js/rider.js';
import { lightAt } from '../src/js/light.js';
import { FINISH } from '../src/js/mountain.js';
import '../src/js/render.js';

test('every shader is whole: a version, a main, and no hole in the template', () => {
  for (const [name, src] of Object.entries(S)) {
    if (typeof src !== 'string') continue;
    assert.ok(src.startsWith('#version 300 es'), name);
    assert.ok(src.includes('void main()'), name);
    assert.ok(!/undefined|NaN|\[object/.test(src), name);
    assert.equal(src.split('{').length, src.split('}').length, name);
  }
});

function whole(d, skinned) {
  const n = d.vertices.length / VERTEX_BYTES;
  assert.ok(Number.isInteger(n) && n > 0);
  for (const i of d.indices) assert.ok(i < n);
  const f = new Float32Array(d.vertices.buffer);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) assert.ok(Number.isFinite(f[i * 8 + k]));
    const w = d.vertices.subarray(i * VERTEX_BYTES + 28, i * VERTEX_BYTES + 32);
    if (skinned) assert.equal(w[0] + w[1] + w[2] + w[3], 255);
  }
}
test('shapes have no loose corners', () => {
  for (const make of [() => M.spruce(1), () => M.spruceFar(1), () => M.boulder(1), M.church, M.litFir, M.lantern, M.piste, M.flags, M.pylon, M.chair, M.station, M.board]) whole(make());
  for (const k of [0, 1, 2]) whole(M.chalet(k));
});
test('skins hang on their bones by all their weight', () => {
  for (const make of [riderMesh, trimMesh, penguinMesh, gullMesh]) whole(make(), true);
});

test('the rider keeps in one piece, whatever the ride asks', () => {
  const r = new Rider();
  const at = { pos: [0, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], vel: [0, 0, -20] };
  for (const extra of [{}, { lean: 1 }, { lean: -1, crouch: 1 }, { air: 1, crouch: 1 }, { stand: 1 }, { sit: 1 }, { cheer: 1, wobble: 1 }, { load: 3, crouch: 1 }])
    for (let i = 0; i < 90; i++) {
      r.pose({ lean: 0, crouch: 0, air: 0, ...at, ...extra }, 1 / 60);
      for (const m of r.bones.slice(0, 15)) {
        assert.ok(m.every(Number.isFinite), JSON.stringify(extra));
        for (const c of [0, 4, 8]) assert.ok(Math.abs(Math.hypot(m[c], m[c + 1], m[c + 2]) - 1) < 1e-3);
      }
      if (i > 20) assert.ok(r.hip[1] > 0.25 || extra.sit, `sat down: ${JSON.stringify(extra)} ${r.hip[1]}`);
    }
  const flat = new Float32Array(256);
  penguinPose(flat, [0, 0, 0], [0, 0, -1], [0, 1, 0], 1, 8);
  assert.ok(flat.every(Number.isFinite));
  gullPose(flat, [0, 0, 0], [0, 0, -1], 1, 1);
  assert.ok(flat.every(Number.isFinite));
});

test('the day only gets later on the way down', () => {
  let last = 99;
  for (let s = 0; s <= FINISH; s += 50) {
    const l = lightAt(s, 100);
    assert.ok(l.high <= last + 1e-9);
    last = l.high;
    for (const k of ['sun', 'zenith', 'horizon', 'glow', 'up', 'down']) assert.ok(l[k].every((v) => v >= 0));
  }
  assert.ok(last < 0);
});
