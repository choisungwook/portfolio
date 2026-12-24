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
  p.game.jumpTo(1380);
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
  p.game.jumpTo(1380);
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
  const said = [];
  let html = '';
  Object.defineProperty(p.$('word'), 'innerHTML', { get: () => html, set: (v) => { said.push(v); html = v; } });
  p.frames(60 * 9);
  assert.ok(said.length >= 1 && said.length === new Set(said).size, said.join(' | '));
});

test('a jump is asked for at the ramp and in deep snow, confirmed when it comes, and then left alone for a while', async () => {
  const p = await openPage();
  await ready(p);
  p.frames(60);
  p.key('Space');
  const said = [];
  let html = '';
  Object.defineProperty(p.$('word'), 'innerHTML', { get: () => html, set: (v) => { html = v; said.push([Math.round(p.game.ride.s), v]); } });
  p.frames(60 * 14, () => {
    if (p.game.ride.s > 172 && !p.game.learnt.jump) p.game.jump();
  });
  const text = said.map(([, v]) => v);
  const ramp = text.findIndex((v) => v.startsWith('Ramp!'));
  assert.ok(ramp >= 0, text.join(' | '));
  assert.ok(text.indexOf('Jump!') > ramp);
  assert.ok(text.some((v) => /^\d\.\d s in the air$/.test(v)));
  said.length = 0;
  p.game.jumpTo(480);
  p.frames(60 * 6);
  assert.ok(said.some(([s, v]) => s > 495 && /try a jump/i.test(v)), said.join(' | '));
});
