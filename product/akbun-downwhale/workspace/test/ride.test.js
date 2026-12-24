import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOUD_TOP, DRIFTS, FINISH, KICKERS, Mountain, centre, drift, furnish, groundHeight, halfWidth, rampAhead, runHeight } from '../src/js/mountain.js';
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
  assert.ok(runHeight(0) - runHeight(FINISH) > 350);
  assert.ok(CLOUD_TOP < runHeight(300) && CLOUD_TOP > runHeight(700));
});

test('the baked mountain stays close to the function it came from', () => {
  for (let s = 20; s < 1440; s += 17) {
    const x = centre(s);
    assert.ok(Math.abs(mountain.height(x, -s) - groundHeight(x, s)) < 0.75, `at ${s}`);
  }
});

test('nobody at the board: it still finds its way to the village', () => {
  const { ride, t, top, widest } = descend(() => idle);
  console.log(`idle: ${t.toFixed(0)} s, top ${(top * 3.6).toFixed(0)} km/h, widest ${widest.toFixed(1)} m`);
  assert.ok(ride.arrived);
  assert.ok(t > 72 && t < 95, `${t}`);
  assert.ok(Math.abs(ride.s - FINISH) < 36);
});

test('random riding, twelve seeds: always arrives, never leaves the run for good, in about a minute and a half', () => {
  const times = [];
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
    times.push(t);
  }
  times.sort((a, b) => a - b);
  assert.ok(times[6] > 75 && times[6] < 110 && times[11] < 150, times.map(Math.round).join(' '));
});

test('full lock to either side does not get out of the run', () => {
  for (const steer of [-1, 1]) {
    const { ride, widest } = descend(() => ({ ...idle, steer }));
    assert.ok(ride.arrived, `stuck at ${ride.s.toFixed(0)}`);
    assert.ok(widest < 26, `went ${widest.toFixed(0)} m past`);
  }
});

test('a ramp throws you, and turning in the air counts half turns', () => {
  const [s, k] = KICKERS[2];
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
  ride.reset(330);
  ride.vel = [0, -4, -14];
  for (let t = 0; t < 8; t += STEP) ride.step({ ...idle, brake: 1 });
  assert.ok(ride.speed < 0.6, `still ${ride.speed}`);
  for (let t = 0; t < 5; t += STEP) ride.step(idle);
  assert.ok(ride.speed > 4);
});

test('the way through is clear of trees and houses', () => {
  assert.ok(things.trees.length > 1500);
  for (const o of mountain.obstacles) {
    const d = Math.abs(o.x - centre(-o.z));
    if (-o.z < FINISH) assert.ok(d - o.r > 3.5, `something stands in the middle at ${-o.z}`);
  }
});

test('deep snow slows any rider down to a glide, and the run goes on after it', () => {
  for (const tuck of [0, 1]) {
    const seen = DRIFTS.map(() => 99);
    let after = 0;
    descend((t, ride) => {
      DRIFTS.forEach(([a, b], i) => {
        if (ride.s > a && ride.s < b) seen[i] = Math.min(seen[i], ride.speed);
      });
      if (ride.s > DRIFTS[0][1] + 60 && ride.s < DRIFTS[1][0]) after = Math.max(after, ride.speed);
      return { ...idle, tuck };
    });
    for (const v of seen) assert.ok(v > 6 && v < 14, `${v.toFixed(1)} m/s`);
    assert.ok(after > 19);
  }
  assert.equal(drift(DRIFTS[0][0] - 1), 0);
});

test('a jump is high and long enough to be seen, and a ramp makes it longer', () => {
  const jump = (s, wait) => {
    let air = 0, high = 0, asked = false;
    const ride = new Ride(mountain, (what, how, more) => {
      if (what === 'land' && asked) air ||= more.air;
    });
    ride.reset(s);
    ride.vel = [0, -6, -19];
    for (let t = 0; t < 6 && !air; t += STEP) {
      const now = !asked && ride.s > s + wait;
      asked ||= now;
      ride.step({ ...idle, jump: now });
      if (asked) high = Math.max(high, ride.pos[1] - mountain.height(ride.pos[0], ride.pos[2]));
    }
    return { air, high };
  };
  const flat = jump(100, 8);
  assert.ok(flat.air > 0.8 && flat.high > 0.9, JSON.stringify(flat));
  for (const [s, , l] of KICKERS) {
    const ramp = jump(s - 25, 25 + l - 2);
    assert.ok(ramp.air > flat.air && ramp.air < 2.6, `ramp at ${s}: ${JSON.stringify(ramp)}`);
  }
});

test('every ramp is announced to whoever comes down its line, and only before its lip', () => {
  for (const [s, k, l] of KICKERS) {
    const at = (q) => centre(q) + k * halfWidth(q);
    assert.ok(Math.abs(rampAhead(at(s), s) - l) < 0.01);
    assert.ok(rampAhead(at(s + l), s + l + 0.1) > l);
    assert.equal(rampAhead(at(s) + 60, s), Infinity);
  }
});

test('in the air the ride knows how soon it lands', () => {
  let said = null, landed = null, t = 0;
  const ride = new Ride(mountain, (what) => {
    if (what === 'land' && said) landed ??= t;
  });
  ride.reset(100);
  ride.vel = [0, -6, -19];
  for (; t < 5 && landed === null; t += STEP) {
    ride.step({ ...idle, jump: t === 0 });
    if (!said && !ride.grounded && ride.landIn < 0.4) said = t + ride.landIn;
  }
  assert.ok(said !== null && landed !== null, `never flew or never knew: ${said} ${landed}`);
  assert.ok(Math.abs(landed - said) < 0.15, `said ${said}, was ${landed}`);
});

test('a landing after a hard turn does not whip the board round', () => {
  for (const [s, side] of [[80, -1], [80, 1], [930, 1], [600, -1]]) {
    const ride = new Ride(mountain);
    ride.reset(s);
    ride.vel = [0, -5, -18];
    let last = null, flew = false;
    for (let t = 0; t < 4; t += STEP) {
      ride.step({ ...idle, steer: t < 1 ? side : 0, jump: Math.abs(t - 1) < STEP / 2 });
      flew ||= !ride.grounded && ride.airTime > 0.4;
      const way = ride.yaw + ride.spin;
      if (last !== null) assert.ok(Math.abs(Math.sin((way - last) / 2)) * 2 < 0.09, `turned ${(way - last).toFixed(2)} in one step at ${ride.s.toFixed(0)}`);
      last = way;
    }
    assert.ok(flew);
  }
});
