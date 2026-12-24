// The page itself, in a browser made of nothing: how it changes places and what it says.

import test from 'node:test';
import assert from 'node:assert/strict';
import { len, sub } from '../src/js/math.js';
import { openPage, ready } from '../testkit/page.js';

/** Frames in which nothing may jump unless the picture is wholly covered. */
function watch(p, n) {
  let last = null;
  let covered = 0;
  p.frames(n, () => {
    const v = p.game.view;
    if (v.fade > 0.999) covered++;
    else if (last) assert.ok(len(sub(v.eye, last)) < 3, `jumped ${len(sub(v.eye, last)).toFixed(0)} m in ${p.game.state}, covered by ${v.fade.toFixed(2)}`);
    last = v.fade > 0.999 ? null : v.eye;
  });
  return covered;
}

test('title, ride, harbour, lift and ride again: every jump in place is covered', async () => {
  const p = await openPage();
  await ready(p);
  watch(p, 60);
  p.key('Space');
  assert.equal(p.game.state, 'ride');
  watch(p, 240);
  p.game.jumpTo(3640);
  p.frames(1);
  watch(p, 60 * 28);
  assert.equal(p.game.state, 'arrived');
  p.key('Space');
  assert.ok(watch(p, 60) >= 1, 'the way to the lift was not covered');
  assert.equal(p.game.state, 'lift');
  assert.ok(watch(p, 60 * 31) >= 4, 'the lift changes its place four times');
  assert.equal(p.game.state, 'ride');
  p.key('KeyR');
  watch(p, 90);
  assert.equal(p.game.state, 'title');
});

test('a wish to leave the lift is kept while the curtain closes for its next place', async () => {
  const p = await openPage();
  await ready(p);
  p.frames(60);
  p.key('Space');
  p.game.jumpTo(3640);
  p.frames(60 * 28);
  p.key('Space');
  p.frames(60);
  while (!p.game.curtain.busy) p.frames(1);
  p.key('Space');
  watch(p, 60);
  assert.equal(p.game.state, 'ride');
});

test('a lesson is said once, not again and again', async () => {
  const p = await openPage();
  await ready(p);
  p.frames(60);
  p.key('Space');
  let writes = 0;
  let html = '';
  Object.defineProperty(p.$('word'), 'innerHTML', { get: () => html, set: (v) => { writes++; html = v; } });
  p.frames(60 * 9);
  assert.ok(writes >= 1 && writes <= 2, `${writes} times`);
});
