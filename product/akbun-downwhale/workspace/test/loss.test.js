// The page itself, in a browser made of nothing: the picture is taken away on the ride.

import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, ready } from '../testkit/page.js';

test('the picture is lost on the ride: it goes on at the same place, lighter, without loading again', async () => {
  const p = await openPage();
  await ready(p);
  p.frames(60);
  p.key('Space');
  p.frames(400);
  const { s } = p.game.ride;
  const was = p.game.guard.level;
  p.lose();
  assert.ok(p.waiting);
  p.frames(30);
  assert.equal(p.game.ride.s, s, 'the ride waits');
  p.giveBack();
  await ready(p);
  assert.equal(p.game.guard.level, was + 1);
  assert.equal(p.game.state, 'ride');
  p.frames(120);
  assert.ok(p.game.ride.s > s + 5);
});

test('a phone that takes the picture from a page out of sight does it no harm, however often', async () => {
  const p = await openPage();
  await ready(p);
  const { level } = p.game.guard;
  for (let i = 0; i < 7; i++) {
    p.look(false);
    p.lose();
    assert.equal(JSON.parse(p.kept.get('downwhale.guard')).front, false);
    p.look(true);
    p.giveBack();
    await ready(p);
  }
  assert.equal(p.game.guard.level, level);
});

test('a phone that keeps taking it from a page in front is told so, and nothing tries for ever', async () => {
  const p = await openPage();
  await ready(p);
  for (let i = 0; i < 4; i++) {
    p.lose();
    p.giveBack();
    if (i < 3) await ready(p);
  }
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(p.waiting && !p.game.picture.ready);
  assert.match(p.$('wait').querySelector('p').textContent, /keeps losing/);
});
