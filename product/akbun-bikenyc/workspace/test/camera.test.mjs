// The flight between the street and the map: smooth, over the roofs, and ending exactly where the two cameras stand.
import './stub-gl.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BikeView, flight } from '../src/js/view.js';
import { wrapAngle } from '../src/js/math.js';

const view = Object.create(BikeView.prototype), near = (a, b, e = 1e-6) => a.forEach((v, i) => { assert.ok(Math.abs(v - b[i]) < e, `${a} is not ${b}`); });
const street = (yaw) => view.pose([100, 1.6, -500], yaw, -0.3, 0, 1.1), map = (x, z) => view.pose([x, 2300, z + 2300 * 1.0951], 0, -0.74, 0, 0.9);

test('a flight starts in the street and ends over the map', () => {
  for (const yaw of [0, 1.2, 3.1, -2]) for (const high of [map(100, -500), map(900, -4000)]) {
    const a = flight(view, street(yaw), high, 0, 0), b = flight(view, street(yaw), high, 1, a.turn);
    near(a.eye, street(yaw).eye); near(a.fwd, street(yaw).fwd); near(b.eye, high.eye, 1e-3); near(b.fwd, high.fwd);
  }
});
test('it rises over the rider, above the walls, and never jumps', () => {
  for (const yaw of [0, 1.2, Math.PI, -2]) for (const high of [map(100, -500), map(900, -4000)]) {
    let turn = 0, last = null;
    for (let i = 0; i <= 180; i++) {
      const low = street(yaw + (i % 2 ? 0.01 : -0.01)), c = flight(view, low, high, i / 180, turn); turn = c.turn; // the bars shake the view a little to both sides
      const aside = Math.hypot(c.eye[0] - 100, c.eye[2] + 500); if (c.eye[1] < 25) /* a narrow street is 14 m between the walls */ assert.ok(aside < 7, `${aside} m to the side at ${c.eye[1]} m`);
      if (last) { assert.ok(c.eye[1] > last.eye[1] * 0.99, 'it only rises'); assert.ok(Math.abs(wrapAngle(c.yaw - last.yaw)) < 0.08 && Math.abs(c.pitch - last.pitch) < 0.05, `turned too fast at ${i}`); }
      last = c;
    }
  }
});
test('from above, a house in the way makes the camera stand steeper', () => {
  const v = Object.create(BikeView.prototype); Object.assign(v, { look: { yaw: 0, pitch: 0 }, up: 12, tilt: -0.88, camYaw: 0 });
  const r = { x: 0, y: 0, z: 0, yaw: 0, v: 0 }, free = v.camera(r, 'above', 0, false, () => false), tight = v.camera(r, 'above', 0, false, (x, y, z) => z > 3);
  assert.ok(free.eye[2] > 5 && free.eye[1] > 9); assert.ok(tight.eye[2] <= 3 && tight.eye[1] > free.eye[1]);
});
