import test from 'node:test';
import assert from 'node:assert/strict';
import { Fingers } from '../src/js/fingers.js';
import { add, len, mad, mul, sub } from '../src/js/math.js';
import { FINISH, KICKERS, Mountain, centre, furnish, halfWidth } from '../src/js/mountain.js';
import { Ride, STEP } from '../src/js/ride.js';
import { Rider } from '../src/js/rider.js';
import { GRABS, grabOf, trickName } from '../src/js/tricks.js';

const mountain = new Mountain();
while (!mountain.bake(400));
furnish(mountain);
const idle = { steer: 0, tuck: 0, brake: 0, jump: false, grab: null };

/** Off the big ramp in the field, with `input(ride)` in the air, until it lands. */
function fly(input) {
  const [s, k] = KICKERS[4];
  let landed = null;
  const ride = new Ride(mountain, (what, how, more) => {
    if (what === 'land' && more.air > 0.5) landed ??= more;
  });
  ride.reset(s - 30);
  ride.pos[0] = centre(s) + k * halfWidth(s);
  ride.pos[1] = mountain.height(ride.pos[0], ride.pos[2]);
  ride.vel = [0, -5, -21];
  for (let t = 0; t < 6 && !landed; t += STEP) ride.step({ ...idle, ...(ride.grounded ? {} : input(ride)) });
  assert.ok(landed, 'never flew');
  return { landed, ride };
}
const letGoInTime = (grab, steer = 0) => (ride) => ({ steer, grab: ride.vel[1] > -6 ? grab : null });

test('every grab: the hand reaches the board in a third of a second and stays there', () => {
  for (const g in GRABS) {
    const r = new Rider();
    const { hand, at } = GRABS[g];
    for (let i = 0; i < 70; i++) {
      r.pose({ pos: [0, 0, 0], up: [0, 1, 0], forward: [0, 0, -1], vel: [0, 0, -18], lean: 0, crouch: 0, air: 1, load: 0, stand: 0, grab: g }, 1 / 60);
      const edge = add(add(mad(r.board.at, r.board.nose, at[0]), mul(r.board.deck, at[1])), mul(r.board.toe, at[2]));
      const gap = len(sub(edge, r.hands[hand]));
      if (i > 21) assert.ok(gap < 0.09, `${g}: the hand is ${gap.toFixed(2)} m from the board after ${i} frames`);
      assert.ok(r.bones.slice(0, 15).every((m) => m.every(Number.isFinite)), g);
    }
  }
});

test('a hold counts when it was held, and gives the jump its name', () => {
  for (const g in GRABS) {
    const { landed, ride } = fly(letGoInTime(g));
    assert.equal(landed.grab, g);
    assert.ok(landed.clean && ride.best.grab === g);
    assert.equal(ride.grab, null);
  }
  assert.equal(fly(() => ({})).landed.grab, null);
  const spun = fly(letGoInTime('method', 1)).landed;
  assert.ok(spun.halfTurns >= 1);
  assert.match(trickName(spun.halfTurns, spun.grab), /^Method \d*[80]$/);
  assert.equal(trickName(0, null), '');
  assert.equal(trickName(2, null), '360');
});

test('a hand still at the board on landing makes it a wobbly one, and never ends the ride', () => {
  const { ride } = fly(() => ({ grab: 'indy' }));
  assert.ok(ride.wobble > 0.4);
  const long = new Ride(mountain);
  for (let t = 0; t < 420 && !long.arrived; t += STEP) long.step({ ...idle, grab: 'nose', jump: Math.floor(t / STEP) % 300 === 0 });
  assert.ok(long.arrived && Math.abs(long.s - FINISH) < 36);
});

test('no hold on the snow', () => {
  const ride = new Ride(mountain);
  for (let t = 0; t < 2; t += STEP) ride.step({ ...idle, grab: 'indy' });
  assert.equal(ride.grab, null);
});

test('each key belongs to one grab', () => assert.equal(new Set(Object.values(GRABS).map((g) => g.key)).size, Object.keys(GRABS).length));

test('a finger put down in the air holds the board, and the first one goes on steering', () => {
  const f = new Fingers();
  f.down(1, 100, 100, 0);
  f.move(1, 140, 100);
  f.down(2, 300, 300, 1000, true);
  assert.equal(f.grab(1050), null, 'too soon: it may be a tap');
  assert.equal(f.grab(1200), 'indy');
  assert.equal(f.steering.dx, 40);
  f.move(2, 300, 220);
  assert.equal(f.grab(1300), 'nose');
  f.up(2, 1500);
  assert.equal(f.grab(1600), null);
});

test('one thumb is enough: in the air it holds, and after landing it steers from where it is', () => {
  const f = new Fingers();
  f.down(1, 200, 500, 0, true);
  f.move(1, 150, 500);
  assert.equal(f.steering, undefined);
  assert.equal(f.grab(300), 'melon');
  f.land();
  assert.equal(f.grab(400), null);
  assert.equal(f.steering.dx, 0);
  f.move(1, 180, 500);
  assert.equal(f.steering.dx, 30);
});

test('the way a finger is drawn chooses the grab', () => {
  assert.deepEqual([[0, 0], [-60, 5], [60, 5], [5, -60], [5, 60]].map(([x, y]) => grabOf(x, y)), ['indy', 'melon', 'method', 'nose', 'tail']);
});
