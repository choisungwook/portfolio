// The little map: where it puts the rider, what it says, and that it costs next to nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RunMap, SIZE, left, onMap, placeAt } from '../src/js/map.js';
import { FINISH, KICKERS, PLACES, centre, halfWidth } from '../src/js/mountain.js';
import { openPage, ready } from '../testkit/page.js';

function figure() {
  const parts = {};
  const count = { writes: 0 };
  const part = () => {
    const o = { at: {}, setAttribute(k, v) { count.writes++; o.at[k] = v; } };
    let text = '';
    Object.defineProperty(o, 'textContent', { get: () => text, set: (v) => { count.writes++; text = v; } });
    return o;
  };
  const names = new Set();
  return { parts, count, names, classList: { toggle: (n, on) => (on ? names.add(n) : names.delete(n)) }, querySelector: (q) => (parts[q] ??= part()) };
}

test('the whole run lies on the map, the peak above and the harbour below', () => {
  let last = -1, cut = 0;
  for (let s = 0; s <= FINISH; s += 10) {
    for (const k of [-1, 0, 1]) {
      const [x, y] = onMap(centre(s) + k * halfWidth(s), s);
      assert.ok(x >= 0 && x <= SIZE[0] && y >= 0 && y <= SIZE[1]);
      if (x < 3.01 || x > SIZE[0] - 3.01) cut++; // held back at the side of the map
    }
    const [, y] = onMap(centre(s), s);
    assert.ok(y > last);
    last = y;
  }
  assert.ok(cut < 8, `${cut} places lie beside the map`);
});

test('what is left goes from 100 to 1 per cent, and ends only in the harbour', () => {
  assert.deepEqual([left(0), left(FINISH / 2), left(FINISH - 1), left(FINISH + 5), left(FINISH + 5, true)], [100, 50, 1, 1, 0]);
  let last = 101;
  for (let s = 0; s < FINISH; s += 3) {
    assert.ok(left(s) <= last && left(s) >= last - 1);
    last = left(s);
  }
});

test('the name under it is that of the place', () => {
  for (const [k, { s }] of PLACES.entries()) assert.deepEqual([placeAt(s), placeAt(s + 1)], [k, k]);
  assert.equal(placeAt(PLACES[3].s - 1), 2);
});

test('it draws the line that was ridden, starts anew, and leaves the page alone in between', () => {
  const el = figure();
  const map = new RunMap(el, (key, n) => `${key} ${n ?? ''}`);
  assert.equal(el.parts.svg.innerHTML.match(/class="ramp"/g).length, KICKERS.length);
  map.update(false, 0, 0, false);
  assert.ok(!el.names.has('on'));
  const before = el.count.writes;
  let frames = 0;
  for (let s = 0; s < FINISH; s += 0.3, frames++) map.update(true, centre(s) + 8, s, false);
  assert.ok(el.names.has('on'));
  assert.ok((el.count.writes - before) / frames < 0.3, `${el.count.writes - before} writes in ${frames} frames`);
  const points = el.parts['.line'].at.points.split(' ').length / 2;
  assert.ok(points > 100 && points < 160, `${points}`);
  map.clear();
  map.update(true, 0, 5, false);
  assert.equal(el.parts['.line'].at.points.split(' ').length, 2);
});

test('it is there for the ride and the harbour, and not on the title or on the lift', async () => {
  const p = await openPage();
  await ready(p);
  p.frames(60);
  const on = () => p.$('map').classList.contains('on');
  assert.equal(on(), false);
  p.key('Space');
  p.frames(5);
  assert.equal(on(), true);
  p.game.jumpTo(1380);
  p.frames(60 * 20);
  assert.equal(p.game.state, 'arrived');
  assert.equal(on(), true);
  assert.equal(p.$('map').querySelector('b').textContent, 'Finished!');
  p.key('Space');
  p.frames(90);
  assert.equal(p.game.state, 'lift');
  assert.equal(on(), false);
});
