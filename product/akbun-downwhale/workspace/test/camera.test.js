import test from 'node:test';
import assert from 'node:assert/strict';
import { Camera, Chase, Curtain, homeGoal, titleGoal } from '../src/js/camera.js';
import { FINISH, KICKERS, Mountain, furnish } from '../src/js/mountain.js';
import { Ride, STEP } from '../src/js/ride.js';
import { dot, len, norm, sub } from '../src/js/math.js';
import { Spring } from '../src/js/spring.js';

const mountain = new Mountain();
while (!mountain.bake(400));
furnish(mountain);

/** Films an evening the way main.js does, and keeps the worst that the picture did from one frame to the next. */
function film({ frame = { wide: true, calm: false }, dt = 1 / 60, from = 2.5, seconds = 40, steer = () => ({}), cutOften = false }) {
  const camera = new Camera(mountain);
  const chase = new Chase();
  let knocked = 0;
  const ride = new Ride(mountain, (what, how, more) => {
    if (what === 'land') chase.thump(how + more.air * 2);
    if (what === 'bump') knocked = 1; // against a tree the rider stops dead, and the picture comes after
  });
  ride.reset(from);
  if (from > 10) ride.vel = [0, -4, -16];
  chase.reset(ride.yaw);
  let mode = from > 10 ? 'ride' : 'title';
  let since = 0;
  let left = 0;
  let last = null;
  const worst = { step: 0, jerk: 0, turn: 0, near: 9, fov: 0, side: 0 };
  for (let t = 0; t < seconds; t += dt) {
    since += dt;
    if (mode === 'title' && since > 1.5) [mode, since] = ['ride', 0];
    if (mode === 'ride') {
      const i = { steer: 0, tuck: 0, brake: 0, jump: false, grab: null, ...steer(t, ride) };
      for (left += dt; left >= STEP; left -= STEP) {
        ride.step(i);
        i.jump = false;
      }
      if (ride.arrived) [mode, since] = ['home', 0];
    }
    const goal = mode === 'title' ? titleGoal(ride.yaw, t, frame) : mode === 'home' ? homeGoal(ride.yaw, since) : chase.goal(ride, mountain, frame, dt);
    if (cutOften && since === 0) camera.cut();
    const v = camera.update(goal, ride.pos, ride.vel, dt);
    const now = { at: sub(v.eye, ride.pos), way: norm(sub(v.look, v.eye)), fov: v.fov };
    assert.ok([...v.eye, ...v.look, v.fov, v.roll].every(Number.isFinite));
    assert.ok(v.eye[1] > mountain.height(v.eye[0], v.eye[2]) + 0.4, `in the snow at ${ride.s.toFixed(0)}`);
    worst.near = Math.min(worst.near, len(now.at));
    // How far beside the middle of the picture the rider is.
    const flat = Math.hypot(now.way[0], now.way[2]) * Math.hypot(now.at[0], now.at[2]);
    worst.side = Math.max(worst.side, Math.abs(Math.asin((now.way[0] * now.at[2] - now.way[2] * now.at[0]) / flat)));
    knocked -= dt;
    if (last && knocked <= 0) {
      const move = sub(now.at, last.at).map((x) => x / dt);
      worst.step = Math.max(worst.step, len(move) * dt);
      if (last.move) worst.jerk = Math.max(worst.jerk, len(sub(move, last.move)));
      worst.turn = Math.max(worst.turn, Math.acos(Math.min(1, dot(now.way, last.way))) / dt);
      worst.fov = Math.max(worst.fov, Math.abs(now.fov - last.fov) / dt);
      now.move = move;
    }
    last = now;
  }
  return { worst, ride, mode };
}

test('from the title to the ride the picture walks round the rider, never through and never in a jump', () => {
  for (const frame of [{ wide: true, calm: false }, { wide: false, calm: false }, { wide: true, calm: true }]) {
    const { worst } = film({ frame, seconds: 12 });
    assert.ok(worst.step < 0.14, `moved ${worst.step.toFixed(2)} m in one frame`);
    assert.ok(worst.jerk < 1.2, `changed its speed by ${worst.jerk.toFixed(2)} m/s in one frame`);
    assert.ok(worst.turn < 2.6, `turned ${worst.turn.toFixed(2)} rad/s`);
    assert.ok(worst.near > 2, `came as near as ${worst.near.toFixed(2)} m`);
  }
});

test('jumps, spins, grabs and hard turns do not knock the picture about', () => {
  for (const [s] of KICKERS.slice(2, 8)) {
    let asked = false;
    const { worst } = film({
      from: s - 26, seconds: 7,
      steer(t, ride) {
        const jump = !asked && ride.s > s + 10;
        asked ||= jump;
        return ride.grounded ? { steer: Math.sin(t * 3), jump } : { steer: 0.6, grab: ride.airTime < 0.9 ? 'method' : null };
      },
    });
    assert.ok(worst.step < 0.22, `kicker at ${s}: moved ${worst.step.toFixed(2)} m in one frame`);
    assert.ok(worst.turn < 2.6, `kicker at ${s}: turned ${worst.turn.toFixed(2)} rad/s`);
    assert.ok(worst.fov < 0.5, `kicker at ${s}: zoomed ${worst.fov.toFixed(2)} a second`);
  }
});

test('on a phone held upright the rider stays in the picture, whatever happens', () => {
  const frame = { wide: false, calm: false };
  const half = Math.atan(Math.tan(0.96 * 1.12 / 2) * (390 / 844)); // the narrowest the lens gets
  const start = film({ frame, seconds: 14 }).worst.side;
  assert.ok(start < half * 0.8, `${start.toFixed(2)} of ${half.toFixed(2)}`);
  const glide = film({ frame, from: 470, seconds: 12 }).worst.side; // in deep snow it looks from the side
  assert.ok(glide < half * 0.8, `deep snow: ${glide.toFixed(2)} of ${half.toFixed(2)}`);
  for (const grab of ['indy', 'method']) {
    let asked = false;
    const { worst } = film({
      frame, from: 722, seconds: 7,
      steer(t, ride) {
        const jump = !asked && ride.s > 758;
        asked ||= jump;
        return { steer: Math.sin(t * 2), jump, grab: ride.grounded ? null : grab };
      },
    });
    assert.ok(worst.side < half * 0.8, `${grab}: ${worst.side.toFixed(2)} of ${half.toFixed(2)}`);
  }
});

test('home at the harbour: round to the front without a jump, at a slow phone too', () => {
  for (const dt of [1 / 60, 1 / 30, 1 / 20]) {
    const { worst, mode } = film({ from: FINISH - 260, seconds: 60, dt });
    assert.equal(mode, 'home');
    assert.ok(worst.step / dt < 9, `moved at ${(worst.step / dt).toFixed(1)} m/s round the rider`);
    assert.ok(worst.turn < 2.2, `turned ${worst.turn.toFixed(2)} rad/s`);
    assert.ok(worst.near > 2);
  }
});

test('this film would notice a hard cut', () => {
  assert.ok(film({ seconds: 4, cutOften: true }).worst.step > 1);
});

test('a place that cannot be walked to changes only behind a closed curtain', () => {
  const c = new Curtain();
  c.t = 0;
  let last = 0;
  let changed = null;
  assert.ok(c.through(() => (changed = c.value)));
  assert.equal(c.through(() => assert.fail('a second change must wait')), false);
  for (let i = 0; i < 240; i++) {
    const v = c.update(1 / 60);
    assert.ok(Math.abs(v - last) < 0.06, 'the curtain itself jumped');
    last = v;
  }
  assert.equal(changed, 1);
  assert.equal(last, 0);
});

test('a spring ends where it should, at any frame rate, and takes the short way round', () => {
  const ends = [1 / 120, 1 / 60, 1 / 20].map((dt) => {
    const s = new Spring(0);
    for (let t = 0; t < 0.5 - 1e-9; t += dt) s.to(1, 5, dt);
    return s.x;
  });
  assert.ok(Math.max(...ends) - Math.min(...ends) < 1e-6);
  const a = new Spring(3, true);
  a.to(-3, 5, 1 / 60);
  assert.ok(a.x < -3 || a.x > 3, `went the long way: ${a.x}`);
});


test('in a jump the rider rises in the picture, and does not only fly along in the middle of it', () => {
  for (const wide of [true, false]) {
    const camera = new Camera(mountain), chase = new Chase(), ride = new Ride(mountain);
    ride.reset(80);
    ride.vel = [0, -6, -19];
    chase.reset(ride.yaw);
    let before = 0, most = -9, after = 0;
    for (let i = 0; i < 260; i++) {
      for (let k = 0; k < 2; k++) ride.step({ steer: 0, tuck: 0, brake: 0, grab: null, jump: i === 90 && k === 0 });
      const v = camera.update(chase.goal(ride, mountain, { wide, calm: false }, 1 / 60), ride.pos, ride.vel, 1 / 60);
      const look = norm(sub(v.look, v.eye)), at = norm(sub(ride.pos, v.eye));
      const up = Math.asin(at[1]) - Math.asin(look[1]); // of the board over the middle of the picture
      assert.ok(up + 0.36 < v.fov / 2, 'the head leaves the picture');
      if (i === 89) before = up;
      if (i > 90 && !ride.grounded) most = Math.max(most, up);
      after = up;
    }
    assert.ok(most - before > 0.1 * camera.at.fov, `rose by ${(most - before).toFixed(2)}`);
    assert.ok(Math.abs(after - before) < 0.12, 'and comes back');
  }
});
