// The look of the suit from outside, in every pose: a whale from behind as well as from the front, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VERTEX_BYTES } from '../src/js/gl.js';
import { add, cross, dot, len, mul, norm, sub } from '../src/js/math.js';
import { Rider, riderMesh } from '../src/js/rider.js';
import { GRABS } from '../src/js/tricks.js';

const mesh = riderMesh();
const floats = new Float32Array(mesh.vertices.buffer);
const count = mesh.vertices.length / VERTEX_BYTES;
const FLUKE = 14, TRUNK = [0, 1];
const bone = Array.from({ length: count }, (_, i) => mesh.vertices[i * VERTEX_BYTES + 24]);
const place = (i) => [floats[i * 8], floats[i * 8 + 1], floats[i * 8 + 2]];

function worn(r) {
  return Array.from({ length: count }, (_, i) => {
    const [x, y, z] = place(i);
    const p = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = mesh.vertices[i * VERTEX_BYTES + 28 + k] / 255;
      if (!w) continue;
      const m = r.bones[mesh.vertices[i * VERTEX_BYTES + 24 + k]];
      for (let a = 0; a < 3; a++) p[a] += w * (m[a] * x + m[4 + a] * y + m[8 + a] * z + m[12 + a]);
    }
    return p;
  });
}

const FORWARD = [0, 0, -1];
const poses = {
  riding: {}, 'leaning out': { lean: 1 }, 'leaning in': { lean: -1, crouch: 1 }, 'in the air': { air: 1, crouch: 1 },
  'at the top': { stand: 1 }, 'on the lift': { sit: 1 }, landing: { load: 3, crouch: 1 },
  ...Object.fromEntries(Object.keys(GRABS).map((grab) => [grab, { air: 1, grab }])),
};
function pose(extra) {
  const r = new Rider();
  for (let i = 0; i < 90; i++) r.pose({ pos: [0, 0, 0], up: [0, 1, 0], forward: FORWARD, vel: [0, 0, -20], lean: 0, crouch: 0, air: 0, ...extra }, 1 / 60);
  return { r, at: worn(r) };
}
const width = (points, way) => {
  const d = points.map((p) => dot(p, way));
  return Math.max(...d) - Math.min(...d);
};

test('nothing sticks out of the back or the hips', () => {
  for (let i = 0; i < count; i++) {
    const [, y, z] = place(i);
    if (y < 1.38) assert.ok(z > -0.26, `something stands ${-z} behind, at a height of ${y}`);
  }
});

for (const [name, extra] of Object.entries(poses))
  test(`${name}: a round trunk and a broad fluke over the head`, () => {
    const { r, at } = pose(extra);
    const origin = (b, p) => [0, 1, 2].map((a) => r.bones[b][a] * p[0] + r.bones[b][4 + a] * p[1] + r.bones[b][8 + a] * p[2] + r.bones[b][12 + a]);
    const hip = origin(0, [0, 0.93, 0]), neck = origin(1, [0, 1.4, 0]), crown = origin(2, [0, 1.79, 0]);
    const spine = sub(neck, hip);
    at.forEach((p, i) => {
      if (!TRUNK.includes(bone[i])) return;
      const t = Math.min(1, Math.max(0, dot(sub(p, hip), spine) / dot(spine, spine)));
      const out = len(sub(p, add(hip, mul(spine, t))));
      assert.ok(out < 0.36, `the trunk reaches ${out} from the spine`);
    });

    const fluke = at.filter((_, i) => bone[i] === FLUKE);
    const middle = mul(fluke.reduce(add), 1 / fluke.length);
    assert.ok(middle[1] > crown[1], 'the fluke is held above the head');
    const across = norm([r.bones[FLUKE][0], r.bones[FLUKE][1], r.bones[FLUKE][2]]);
    assert.ok(width(fluke, across) > 0.55, 'a fluke, not a knob');
    const blade = at.filter((_, i) => bone[i] === FLUKE && place(i)[2] < -0.58);
    assert.ok(width(blade, [r.bones[FLUKE][4], r.bones[FLUKE][5], r.bones[FLUKE][6]]) < 0.12, 'flat');
  });

test('the camera behind sees the breadth of the fluke, not its edge', () => {
  for (const name of ['riding', 'leaning out', 'leaning in']) {
    const fluke = pose(poses[name]).at.filter((_, i) => bone[i] === FLUKE);
    const seen = width(fluke, cross(FORWARD, [0, 1, 0]));
    assert.ok(seen > 0.35, `${name}: ${seen}`);
  }
});

test('the cloth of hips and legs does not stretch like a web', () => {
  for (const [name, extra] of Object.entries(poses)) {
    const { at } = pose(extra);
    const low = (i) => place(i)[1] < 1.1 && [0, 1, 5, 6, 7, 10, 11, 12].includes(bone[i]);
    let most = 0;
    for (let i = 0; i < mesh.indices.length; i += 3)
      for (let k = 0; k < 3; k++) {
        const a = mesh.indices[i + k], b = mesh.indices[i + ((k + 1) % 3)];
        if (low(a) && low(b)) most = Math.max(most, len(sub(at[a], at[b])));
      }
    assert.ok(most < 0.16, `${name}: ${most}`);
  }
});
