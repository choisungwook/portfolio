import test from 'node:test';
import assert from 'node:assert/strict';
import { Pace } from '../src/js/pace.js';

/** Run frames whose time depends on the resolution, as on a real card behind a 60 Hz display. */
function run(pace, frames, cost) { const said = []; for (let i = 0; i < frames; i++) { const a = pace.push(Math.max(1, Math.ceil(cost(pace.res) / 16.7)) * 16.7); if (a) said.push(a); } return said; }

test('a fast card keeps every pixel', () => { const p = new Pace(); assert.deepEqual(run(p, 2000, () => 9), []); assert.equal(p.res, 1); });
test('a card that is a little too slow loses resolution, not the picture', () => { const p = new Pace(); assert.deepEqual(run(p, 900, (r) => 21 * r * r), []); assert.ok(p.res < 1 && p.ms < 18, `${p.res} ${p.ms}`); });
test('resolution comes back when there is room, and stops hunting', () => { const p = new Pace(); run(p, 500, (r) => 21 * r * r); run(p, 2500, () => 6); assert.equal(p.res, 1); });
test('a jolt while new streets are built costs nothing', () => { const p = new Pace(); let i = 0; assert.deepEqual(run(p, 3000, () => (i++ % 400 < 9 ? 120 : 12)), []); assert.equal(p.res, 1); });
test('a 30 Hz display keeps its resolution', () => { const p = new Pace(); assert.deepEqual(run(p, 2000, () => 33), []); assert.equal(p.res, 1); });
test('a hopeless card gets a simpler picture, and a hanging one stops', () => { assert.ok(run(new Pace(), 1500, () => 90).includes('simpler')); assert.equal(run(new Pace(), 5, () => 900).at(-1), 'stop'); });
test('at 120 Hz every frame stays for two refreshes, also when the card could sometimes do one', () => {
  const p = new Pace(), step = 1000 / 120, drawn = []; let free = 0;
  for (let k = 1; k < 1200; k++) { const now = k * step; if (!p.due(now) || free > now) continue; drawn.push(k); p.last = now; free = now + (k % 3 ? 7 : 13); }
  const gaps = drawn.slice(60).map((k, i, a) => (i ? k - a[i - 1] : 2)); assert.equal(p.beat, 2); assert.ok(gaps.every((g) => g === 2), `${gaps.slice(0, 20)}`);
});
