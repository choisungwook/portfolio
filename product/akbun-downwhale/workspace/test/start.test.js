// The page itself, in a browser made of nothing: starting, and what can go wrong on the way.

import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage, ready } from '../testkit/page.js';

test('the picture is lost while the page loads: the evening still begins', async () => {
  for (const when of ['before the picture is begun', 'while it is made', 'and is back at once']) {
    const p = await openPage();
    if (when !== 'before the picture is begun') await p.until(() => p.game);
    p.lose();
    if (when !== 'and is back at once') await new Promise((r) => setTimeout(r, 30));
    p.giveBack();
    await ready(p);
    p.frames(60);
    p.key('Space');
    p.frames(200);
    assert.equal(p.game.state, 'ride', when);
    assert.ok(p.game.ride.s > 2.6, when);
    assert.ok(!p.waiting, when);
  }
});

test('after the lightest picture failed too, the page waits to be asked', async () => {
  const p = await openPage({ memory: { 'downwhale.guard': JSON.stringify({ level: 3, front: true, at: Date.now() }) } });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(p.game, undefined);
  p.win.fire('pointerup');
  await ready(p);
});

test('looking at one level is not remembered', async () => {
  const p = await openPage({ query: '?level=3' });
  await ready(p);
  assert.equal(p.game.renderer.q.patch, 64);
  p.look(false);
  assert.equal(JSON.parse(p.kept.get('downwhale.guard')).level, 1);
});
