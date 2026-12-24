import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOUD_TOP, FINISH, KICKERS, Mountain, centre, furnish, groundHeight, halfWidth, runHeight } from '../src/js/mountain.js';
import { Ride, STEP } from '../src/js/ride.js';
import { rng } from '../src/js/math.js';

const mountain = new Mountain();
while (!mountain.bake(400));
const things = furnish(mountain);

function descend(steer, limit = 420) {
  const log = [];
  const ride = new Ride(mountain, (what, how, more) => log.push({ what, how, more, s: ride.s }));
  let t = 0;
  let top = 0;
  let widest = -1e9;
  while (!ride.arrived && t < limit) {
    ride.step(steer(t, ride));
    t += STEP;
    top = Math.max(top, ride.speed);
    widest = Math.max(widest, Math.abs(ride.pos[0] - centre(ride.s)) - halfWidth(ride.s));
    assert.ok(ride.pos.every(Number.isFinite), `lost at ${t.toFixed(1)} s`);
    assert.ok(ride.pos[1] > mountain.height(ride.pos[0], ride.pos[2]) - 0.01, `under the snow at ${ride.s.toFixed(0)}`);
  }
  return { ride, t, top, widest, log };
}
const idle = { steer: 0, tuck: 0, brake: 0, jump: false };

test('the run only ever goes down, from above the clouds to the village', () => {
  for (let s = 2; s < FINISH; s += 2) assert.ok(runHeight(s) <= runHeight(s - 2));
  assert.ok(runHeight(0) - runHeight(FINISH) > 900);
  assert.ok(CLOUD_TOP < runHeight(800) && CLOUD_TOP > runHeight(1700));
});

test('the baked mountain stays close to the function it came from', () => {
  for (let s = 20; s < 3700; s += 37) {
    const x = centre(s);
    assert.ok(Math.abs(mountain.height(x, -s) - groundHeight(x, s)) < 0.75, `at ${s}`);
  }
});

test('nobody at the board: it still finds its way to the village', () => {
  const { ride, t, top, widest } = descend(() => idle);
  console.log(`idle: ${t.toFixed(0)} s, top ${(top * 3.6).toFixed(0)} km/h, widest ${widest.toFixed(1)} m`);
  assert.ok(ride.arrived);
  assert.ok(t > 120 && t < 300);
  assert.ok(Math.abs(ride.s - FINISH) < 36);
});

test('random riding, twelve seeds: always arrives, never leaves the run for good', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const r = rng(seed);
    let steer = 0;
    let until = 0;
    let tuck = 0;
    const { ride, t, widest } = descend((now) => {
      let jump = false;
      if (now > until) {
        until = now + 0.2 + r() * 2;
        steer = r() < 0.25 ? 0 : r() * 2 - 1;
        tuck = r() < 0.4 ? 1 : 0;
        jump = r() < 0.3;
      }
      return { steer, tuck, brake: 0, jump };
    });
    assert.ok(ride.arrived, `seed ${seed} stuck at ${ride.s.toFixed(0)} after ${t.toFixed(0)} s`);
    assert.ok(widest < 26, `seed ${seed} went ${widest.toFixed(0)} m past the edge`);
  }
});

test('full lock to either side does not get out of the run', () => {
  for (const steer of [-1, 1]) {
    const { ride, widest } = descend(() => ({ ...idle, steer }));
    assert.ok(ride.arrived, `stuck at ${ride.s.toFixed(0)}`);
    assert.ok(widest < 26, `went ${widest.toFixed(0)} m past`);
  }
});

test('a ramp throws you, and turning in the air counts half turns', () => {
  const [s, k] = KICKERS[4];
  const seen = [];
  const ride = new Ride(mountain, (what, how, more) => seen.push({ what, more }));
  ride.reset(s - 30);
  ride.pos[0] = centre(s) + k * halfWidth(s);
  ride.pos[1] = mountain.height(ride.pos[0], ride.pos[2]);
  ride.vel = [0, -5, -21];
  for (let t = 0; t < 6 && !seen.some((e) => e.what === 'land' && e.more.air > 0.5); t += STEP)
    ride.step({ ...idle, steer: ride.grounded ? 0 : 1 });
  const land = seen.find((e) => e.what === 'land' && e.more.air > 0.5);
  assert.ok(land, 'never flew');
  assert.ok(land.more.halfTurns >= 1);
});

test('braking stops the board on a steep slope, and letting go sets off again', () => {
  const ride = new Ride(mountain);
  ride.reset(700);
  ride.vel = [0, -4, -14];
  for (let t = 0; t < 8; t += STEP) ride.step({ ...idle, brake: 1 });
  assert.ok(ride.speed < 0.6, `still ${ride.speed}`);
  for (let t = 0; t < 5; t += STEP) ride.step(idle);
  assert.ok(ride.speed > 4);
});

test('the way through is clear of trees and houses', () => {
  assert.ok(things.trees.length > 2500);
  for (const o of mountain.obstacles) {
    const d = Math.abs(o.x - centre(-o.z));
    if (-o.z < FINISH) assert.ok(d - o.r > 3.5, `something stands in the middle at ${-o.z}`);
  }
});
