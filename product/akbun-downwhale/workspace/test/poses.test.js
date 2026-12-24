// The pose sheet: which pose a moment asks for, and what the rider does with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cross, dot, len, norm, sub } from '../src/js/math.js';
import { Mountain } from '../src/js/mountain.js';
import { POSES, moment } from '../src/js/poses.js';
import { Ride } from '../src/js/ride.js';
import { Rider } from '../src/js/rider.js';

const calm = { stand: 0, still: 0, crouch: 0, lean: 0, speed: 20, air: 0, rise: 0, landIn: Infinity, landed: 0 };
const most = (at) => Object.entries(moment({ ...calm, ...at })).sort((a, b) => b[1] - a[1])[0][0];
const DOWN = [0, 0, -1];
function posed(extra, frames = 90) {
  const r = new Rider();
  for (let i = 0; i < frames; i++) {
    if (extra.landed) r.landed = 1; // it dies away by itself
    r.pose({ pos: [0, 0, 0], up: [0, 1, 0], forward: DOWN, vel: [0, 0, -20], lean: 0, crouch: 0, air: 0, ...extra }, 1 / 60);
  }
  return r;
}

test('each moment has its pose', () => {
  assert.equal(most({}), 'cruise');
  assert.equal(most({ crouch: 1 }), 'tuck');
  assert.equal(most({ lean: -1 }), 'heels');
  assert.equal(most({ lean: 1 }), 'toes');
  assert.equal(most({ still: 1, speed: 9 }), 'easy');
  assert.equal(most({ stand: 1, speed: 0 }), 'top');
  assert.equal(most({ air: 1, rise: 5.5, landIn: 1.1 }), 'pop');
  assert.equal(most({ air: 1, rise: 0, landIn: 0.6 }), 'float');
  assert.equal(most({ air: 1, rise: -5, landIn: 0.1 }), 'reach');
  assert.equal(most({ landed: 1 }), 'land');
});

test('the shares always make one whole', () => {
  const some = [0, 0.3, 1];
  for (const stand of some) for (const still of some) for (const crouch of some) for (const lean of [-1, -0.2, 0, 1])
    for (const air of [0, 1]) for (const landed of some) {
      const shares = Object.values(moment({ ...calm, stand, still, crouch, lean, air, landed, rise: 3, landIn: 0.3 }));
      assert.ok(shares.every((x) => x >= 0) && Math.abs(shares.reduce((a, b) => a + b) - 1) < 1e-9);
    }
});

test('the face looks where the ride goes, also with the tail first', () => {
  for (const extra of [{}, { crouch: 1 }, { still: 1 }, { air: 1, landIn: 1 }, { air: 1, landIn: 0.1 }, { forward: [0, 0, 1] }]) {
    const r = posed(extra);
    assert.ok(dot(norm([r.gaze[0], 0, r.gaze[2]]), DOWN) > Math.cos(0.65), `${JSON.stringify(extra)}: ${r.gaze}`);
  }
});

test('in a turn the face is ahead of the board, to the side it turns to', () => {
  const right = cross(DOWN, [0, 1, 0]);
  for (const forward of [DOWN, [0, 0, 1]]) {
    const [left, straight, out] = [-1, 0, 1].map((lean) => dot(posed({ lean, forward }).gaze, right));
    assert.ok(left < straight - 0.2 && out > straight + 0.2, `${left} ${straight} ${out}`);
  }
});

test('the body leans to the side of the turn, also with the tail first', () => {
  for (const forward of [DOWN, [0, 0, 1]]) for (const lean of [-1, 1]) assert.ok(posed({ lean, forward }).hip[0] * lean > 0.1);
});

test('elbows stay bent on the snow, and the hands are held apart in the air', () => {
  const spread = (r) => len(sub(r.hands[0], r.hands[1]));
  for (const extra of [{}, { crouch: 1 }, { lean: 1 }, { lean: -1 }, { still: 1 }]) assert.ok(spread(posed(extra)) < 1.15, JSON.stringify(extra));
  assert.ok(spread(posed({ air: 1, landIn: 1 })) > spread(posed({})) + 0.05);
});

test('a jump, frame by frame: up on long legs, knees drawn up, legs let down, weight taken, and nothing snaps', () => {
  const mountain = new Mountain();
  while (!mountain.bake(400));
  const rider = new Rider();
  const ride = new Ride(mountain, (what, how, more) => {
    if (what === 'land' && more.air > 0.16) rider.thump(how + more.air * 3);
  });
  ride.reset(100);
  ride.vel = [0, -6, -19];
  const seen = [];
  const legs = [];
  let last = null;
  for (let i = 0; i < 260; i++) {
    for (let k = 0; k < 2; k++) ride.step({ steer: 0, tuck: 0, brake: 0, grab: null, jump: i === 90 && k === 0 });
    const f = norm([Math.sin(ride.yaw), 0, -Math.cos(ride.yaw)]);
    rider.pose({
      pos: ride.pos, up: ride.normal, forward: f, vel: ride.vel, lean: ride.lean, crouch: ride.crouch, load: ride.load,
      air: ride.grounded ? 0 : Math.min(1, ride.airTime * 5), rise: ride.rise, landIn: ride.landIn, still: ride.still,
    }, 1 / 60);
    const now = { hands: rider.hands.map((h) => sub(h, rider.hip)), leg: len(sub(rider.hip, rider.board.at)) };
    if (last && i > 60) {
      for (const h of [0, 1]) assert.ok(len(sub(now.hands[h], last.hands[h])) < 0.075, `a hand jumped ${len(sub(now.hands[h], last.hands[h])).toFixed(3)} m at frame ${i}`);
      assert.ok(Math.abs(now.leg - last.leg) < 0.05, `the legs snapped at frame ${i}`);
    }
    last = now;
    if (i > 90) legs.push(now.leg);
    const name = Object.entries(rider.shares).sort((a, b) => b[1] - a[1])[0][0];
    if (i >= 90 && seen.at(-1) !== name) seen.push(name);
  }
  assert.match(seen.join(' '), /pop float reach land/);
  const [top, low] = [legs.slice(0, 25), legs.slice(20, 50)];
  assert.ok(Math.max(...top) > 0.85 && Math.min(...low) < 0.62, `${Math.max(...top)} ${Math.min(...low)}`);
});

test('the sheet is a handful of numbers', () => {
  assert.ok(JSON.stringify(POSES).length < 3000);
});

/** Where a joint of the model is now. */
const joint = (r, bone, p) => [0, 1, 2].map((a) => r.bones[bone][a] * p[0] + r.bones[bone][4 + a] * p[1] + r.bones[bone][8 + a] * p[2] + r.bones[bone][12 + a]);

test('hands balance and do not bless: easy elbows, hands below the shoulders, palms to the snow or the thigh', () => {
  const moments = {
    cruise: {}, tuck: { crouch: 1 }, heels: { lean: -1 }, toes: { lean: 1 }, easy: { still: 1, vel: [0, 0, -9] }, top: { stand: 1, vel: [0, 0, 0] },
    land: { landed: 1 }, pop: { air: 1, rise: 5.5, landIn: 1 }, float: { air: 1, landIn: 1 }, reach: { air: 1, landIn: 0.05 }, 'tail first': { forward: [0, 0, 1] },
  };
  for (const [name, extra] of Object.entries(moments)) {
    const r = posed(extra, 160);
    [1, -1].forEach((s, i) => {
      const k = 3 + i * 5;
      const [shoulder, elbow] = [joint(r, k, [s * 0.165, 1.345, 0]), joint(r, k, [s * 0.41, 1.25, 0])];
      const wrist = joint(r, k + 1, [s * 0.63, 1.158, 0]);
      const open = Math.acos(dot(norm(sub(shoulder, elbow)), norm(sub(wrist, elbow))));
      assert.ok(open > 1.75, `${name}, hand ${i}: the elbow is folded to ${((open * 180) / Math.PI).toFixed(0)} degrees`);
      assert.ok(norm(sub(wrist, elbow))[1] < 0.35, `${name}, hand ${i}: the forearm stands up`);
      assert.ok(r.hands[i][1] < shoulder[1] + 0.02, `${name}, hand ${i}: over the shoulder`);
      // The palm is modelled looking down, so the back of the hand is the third axis of its bone, up.
      const back = [r.bones[15 + i][4], r.bones[15 + i][5], r.bones[15 + i][6]];
      const out = sub(r.hands[i], r.hip);
      assert.ok(back[1] > -0.2 && dot(back, norm([out[0], 0, out[2]])) > -0.35, `${name}, hand ${i}: the palm is shown`);
    });
  }
});

test('no elbow jumps and no arm is wrung, whatever follows whatever', () => {
  const ways = [
    {}, { crouch: 1 }, { lean: 1 }, { lean: -1 }, { still: 1 }, { air: 1, rise: 5.5, landIn: 1 }, { air: 1, landIn: 1 }, { air: 1, landIn: 0.05 },
    { air: 1, landIn: 1, grab: 'indy' }, { air: 1, landIn: 1, grab: 'method' }, { air: 1, landIn: 1, grab: 'nose' }, { landed: 1 },
  ];
  const turn = (a, b, k) => Math.acos(Math.min(1, dot([a[k], a[k + 1], a[k + 2]], [b[k], b[k + 1], b[k + 2]])));
  for (const from of ways) for (const to of ways) {
    const r = posed(from, 60);
    // From the shoulder, for the whole body may go to the other side of a turn.
    const bent = () => [0, 1].map((h) => sub(r.elbows[h], joint(r, 3 + h * 5, [h ? -0.165 : 0.165, 1.345, 0])));
    let elbows = bent(), arms = r.bones.map((m) => [...m]);
    for (let i = 0; i < 40; i++) {
      if (to.landed) r.landed = 1;
      r.pose({ pos: [0, 0, 0], up: [0, 1, 0], forward: DOWN, vel: [0, 0, -20], lean: 0, crouch: 0, air: 0, ...to }, 1 / 60);
      const now = r.bones.map((m) => [...m]), joints = bent();
      const what = `${JSON.stringify(from)} to ${JSON.stringify(to)}, frame ${i}`;
      for (const h of [0, 1]) {
        assert.ok(len(sub(joints[h], elbows[h])) < 0.1, `${what}: elbow ${h} moved ${len(sub(joints[h], elbows[h])).toFixed(2)} m`);
        for (const bone of [3 + h * 5, 4 + h * 5, 15 + h]) for (const k of [0, 4]) assert.ok(turn(now[bone], arms[bone], k) < 0.6, `${what}: bone ${bone} turned ${turn(now[bone], arms[bone], k).toFixed(2)}`);
      }
      elbows = joints;
      arms = now;
    }
  }
  for (const still of [...ways, { stand: 1, vel: [0, 0, 0] }, { sit: 1 }, { stand: 1, cheer: 1, vel: [0, 0, 0] }]) {
    const r = posed(still, 90);
    for (const h of [0, 1]) for (const [a, b] of [[3 + h * 5, 4 + h * 5], [4 + h * 5, 15 + h]]) {
      const [m, n] = [r.bones[a], r.bones[b]];
      // The turn from the upper bone to the lower one, and of it only what goes round the arm. The bend does not count.
      const to = [0, 1, 2].map((i) => [0, 1, 2].map((j) => n[i] * m[j] + n[4 + i] * m[4 + j] + n[8 + i] * m[8 + j]));
      const w = Math.sqrt(Math.max(0, 1 + to[0][0] + to[1][1] + to[2][2])) / 2;
      const axis = [to[2][1] - to[1][2], to[0][2] - to[2][0], to[1][0] - to[0][1]].map((x) => x / (4 * w));
      const arm = norm(sub(r.hands[h], r.elbows[h]));
      const wrung = Math.abs(2 * Math.atan2(dot(axis, arm), w));
      assert.ok(Math.min(wrung, 2 * Math.PI - wrung) < 1.9, `${JSON.stringify(still)}: bones ${a} and ${b} are wrung by ${wrung.toFixed(2)}`);
    }
  }
});
