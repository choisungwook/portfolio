// How the traveller moves. The pictures are in testkit/sheet.html; here is what must hold in all of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Dust, GRAINS, PUFFS } from '../src/js/dust.js';
import { FAST, HOLD, Journey, STRIKE, hands } from '../src/js/journey.js';
import { dist, dot, len, vec } from '../src/js/math.js';
import { POSES } from '../src/js/poses.js';
import { Builder, wrap } from '../src/js/shapes.js';
import { Suit, suitMesh } from '../src/js/suit.js';
import { ground, pilot, play } from './pilot.js';

const WRISTS = [[0.5, 0.985, 0], [-0.5, 0.985, 0]];
/** A place of the suit as it was made, where a bone has carried it. */
const carried = (m, [x, y, z]) => [0, 1, 2].map((q) => m[q] * x + m[4 + q] * y + m[8 + q] * z + m[12 + q]);
const wrists = (suit) => [carried(suit.list[4], WRISTS[0]), carried(suit.list[9], WRISTS[1])];

test('no hand jumps, all the way round', () => {
  const suit = new Suit();
  let before = null, mode = '';
  play(260, {
    each: (t, _, j) => {
      suit.pose(j, 1 / 60);
      assert.ok(suit.bones.every(Number.isFinite), `${j.mode} at ${t}`);
      const now = wrists(suit);
      if (before)
        now.forEach((w, i) => {
          const fast = dist(w, before[i]) * 60, most = j.work ? 20 : j.mode === 'moon' ? 11 : 8;
          assert.ok(fast < most, `hand ${i} moves ${fast.toFixed(1)} m/s in ${j.mode} after ${mode} at ${t.toFixed(1)} s`);
        });
      before = now;
      mode = j.mode;
    },
  });
});

test('leaving the Moon, the arms are thrown open and never fold as if in prayer', () => {
  const suit = new Suit();
  let highest = -9, seen = 0;
  play(260, {
    each: (_t, _, j) => {
      suit.pose(j, 1 / 60);
      if (j.mode !== 'launch') return !seen;
      seen++;
      const [l, r] = wrists(suit);
      if (j.since > 0.4) assert.ok(dist(l, r) > 0.62, `the hands are ${dist(l, r).toFixed(2)} m apart after ${j.since.toFixed(1)} s`);
      if (j.since < 1.5) highest = Math.max(highest, Math.min(dot(l, j.up), dot(r, j.up)));
    },
  });
  assert.ok(seen > 600);
  assert.ok(highest > 1.75, `both hands go over the head, not only to ${highest.toFixed(2)} m`);
});

test('every time it comes down, the hands stay below the shoulders and the knees take the blow slowly', () => {
  const suit = new Suit(), landings = [];
  play(420, {
    how: (j, h) => {
      pilot(j, h);
      if (j.mode === 'moon' && j.since < 3) Object.assign(h, { plant: false, run: 0, turn: 0, jump: false });
    },
    each: (_t, _, j) => {
      suit.pose(j, 1 / 60);
      if (j.mode === 'fall' && j.since > 4) {
        const shoulder = dot(carried(suit.list[1], [0, 1.43, 0]), j.up);
        for (const w of wrists(suit)) assert.ok(dot(w, j.up) < shoulder + 0.04, `a hand ${(dot(w, j.up) - shoulder).toFixed(2)} m over the shoulders at ${j.alt.toFixed(0)} m`);
      }
      if (j.mode !== 'moon' || j.since > 3) return landings.length < 3;
      landings[j.landings - 1] ??= { low: 9 };
      const seen = landings[j.landings - 1], hip = dot(carried(suit.list[0], [0, 0.92, 0]), j.pos.map((x) => x / len(j.pos)));
      seen.low = Math.min(seen.low, hip);
      for (const at of [0.5, 1.2, 2.6]) if (j.since < at) seen[at] = hip;
      return true;
    },
  });
  assert.ok(landings.length >= 2, `${landings.length} landings`);
  for (const l of landings.slice(0, 2)) assert.ok(l.low < 0.64 && l[0.5] < 0.68 && l[1.2] < 0.86 && l[2.6] > 0.88, JSON.stringify(landings));
});

test('both hands hold the staff over the head and bring it down to the place of the flag', () => {
  const suit = new Suit(), j = new Journey(ground), heights = {};
  play(200, {
    j,
    each: (_t, _, j) => {
      suit.pose(j, 1 / 60);
      if (!j.work) return !j.flag.planted;
      const up = j.pos.map((x) => x / len(j.pos)), [l, r] = wrists(suit);
      const when = j.work.t < 0.9 ? '' : j.work.t < 1 ? 'above' : j.work.t >= STRIKE + 0.1 && j.work.t < STRIKE + 0.4 ? 'down' : '';
      if (!when) return true;
      heights[when] = Math.min(dot(l, up), dot(r, up));
      for (const i of [0, 1]) assert.ok(dist([l, r][i], suit.grip[i]) < 0.17, `hand ${i} is ${dist([l, r][i], suit.grip[i]).toFixed(2)} m off the staff, ${when}`);
      return true;
    },
  });
  assert.ok(heights.above > 1.65 && heights.down < 1, JSON.stringify(heights));
});

test('a push is felt within a second: gas, motes that streak, and speed', () => {
  const j = new Journey(ground), dust = new Dust(ground), suit = new Suit(), h = Object.assign(hands(), { push: 1 });
  let gas = 0;
  const still = len(j.vel);
  play(3, {
    j,
    how: (_, hand) => Object.assign(hand, h),
    each: () => {
      suit.pose(j, 1 / 60);
      dust.update(j, 1 / 60);
      dust.jet(j, suit, 1 / 60);
      gas = Math.max(gas, dust.gas);
    },
  });
  assert.ok(gas > 40 && gas <= PUFFS, `${gas} puffs`);
  assert.ok(len(j.vel) > still + 35, `${len(j.vel).toFixed(0)} m/s after 3 s`);
  assert.ok(len(dust.trail) > 0.9, `streaks of ${len(dust.trail).toFixed(2)} m`);
  assert.ok(len(j.vel) < FAST && len(j.pos) > HOLD);
  for (let k = 0; k < PUFFS; k++) if (dust.puffs[k * 4 + 3]) assert.ok(dot(dust.puffs.subarray(k * 4, k * 4 + 3), j.fwd) < 0.2, 'gas goes out behind');
});

test('the flag throws up dust that flies clean curves and is gone in seconds', () => {
  const dust = new Dust(ground), j = new Journey(ground), at = vec();
  play(200, { j, how: pilot, each: (_, __, j) => !j.flag.planted });
  at.splice(0, 3, ...j.pos);
  dust.burst(at);
  let most = 0, highest = 0, t = 0;
  do {
    dust.update(j, 1 / 60);
    most = Math.max(most, dust.alive);
    for (let k = 0; k < GRAINS; k++) if (dust.grains[k * 4 + 3]) highest = Math.max(highest, len(dust.grains.subarray(k * 4, k * 4 + 3)) - len(at));
    t += 1 / 60;
  } while (dust.alive && t < 20);
  assert.ok(most > 400, `${most} grains`);
  assert.ok(highest > 2 && highest < 5, `${highest.toFixed(1)} m high`);
  assert.ok(t > 2.5 && t < 6, `gone after ${t.toFixed(1)} s`);
});

test('every pose is one the body can take', () => {
  for (const [name, p] of Object.entries(POSES))
    for (const at of [5, 8]) assert.ok(Math.hypot(p[at], p[at + 1], p[at + 2]) < 0.56, `${name}: a hand ${Math.hypot(p[at], p[at + 1], p[at + 2]).toFixed(2)} m from the shoulder`);
});

test('the skin of the suit costs little: only the blocks it passes are worked out', () => {
  const box = [[-1, -1, -1], [1, 1, 1]], ball = { a: [0, 0, 0], e: [0.5, 0.5, 0.5], color: [1, 1, 1], bones: [0], aux: [0, 0, 0, 0] };
  const b = new Builder(9000), looks = wrap(b, [ball], [[[0, -1, 0], [0, 1, 0]]], box, 0.05);
  assert.ok(b.count > 1000);
  assert.ok(looks < 41 ** 3 * 0.7, `${looks} looks`);
  for (let k = 0; k < b.count; k++) assert.ok(Math.abs(len(b.f.subarray(k * 8, k * 8 + 3)) - 0.5) < 0.012);
  // What the first version, which worked out everything, came to.
  const m = suitMesh();
  assert.deepEqual([m.index.length / 3], [30124]);
});
