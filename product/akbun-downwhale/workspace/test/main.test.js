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

/** Rides once and notes what is on the screen. `hand` steers. */
async function read({ seconds = 100, hand = () => {}, query = '' } = {}) {
  const p = await openPage({ query });
  await ready(p);
  p.frames(60);
  p.key('Space');
  const on = (id) => p.$(id).classList.contains('on');
  const seen = [];
  let texts = 0, both = 0, frames = 0;
  let last = '';
  p.frames(60 * seconds, () => {
    hand(p);
    if (p.game.state === 'ride') {
      frames++;
      if (on('word') || on('line')) texts++;
    }
    if (on('word') && on('line')) both++;
    const now = on('word') ? p.$('word').innerHTML : '';
    if (now && now !== last) seen.push([Math.round(p.game.ride.s), now]);
    last = now;
  });
  return { p, seen, both, share: texts / frames, text: seen.map(([, v]) => v) };
}

test('one text at a time, all the way down, and for much of the way none', async () => {
  const still = await read();
  assert.equal(still.p.game.state, 'arrived');
  assert.equal(still.both, 0, 'two texts at once');
  assert.ok(still.share < 0.55, `a text for ${(still.share * 100).toFixed(0)}% of the ride`);
  let last = -9, t = 0;
  const busy = await read({
    hand(p) {
      t += 1 / 60;
      const { ride, held } = p.game;
      if (ride.grounded && ride.s > 60 && t - last > 4) {
        p.game.jump();
        last = t;
      }
      held[!ride.grounded && ride.airTime > 0.2 && ride.landIn > 0.5 ? 'add' : 'delete']('indy');
      held[t % 6 < 1 ? 'add' : 'delete']('left');
    },
  });
  assert.equal(busy.both, 0, 'two texts at once');
  assert.ok(busy.text.some((v) => v.includes('Indy')));
  assert.ok(busy.share < 0.6, `a text for ${(busy.share * 100).toFixed(0)}% of the ride`);
});

test('no other text joins hers: not the sound button, not a lost camera picture', async () => {
  const p = await openPage();
  await ready(p);
  p.frames(60);
  p.key('Space');
  for (let i = 0; i < 600 && !p.game.teller.line; i++) p.frames(1);
  assert.ok(p.$('line').classList.contains('on'));
  const both = () => p.$('word').classList.contains('on') && p.$('line').classList.contains('on');
  p.key('KeyM');
  p.frames(40, () => assert.ok(!both(), 'the sound button'));
  assert.ok(p.$('word').classList.contains('on'));
  p.frames(60);
  Object.defineProperty(p.game.body, 'gone', { get: () => true });
  p.frames(60, () => assert.ok(!both(), 'out of view'));
  assert.ok(p.$('word').classList.contains('on'));
});

test('a lesson is short, and is not said for ever', async () => {
  const { text } = await read({ seconds: 14 });
  assert.ok(text.filter((v) => v === 'Slide to carve').length <= 2, text.join(' | '));
});

test('a jump is asked for at the ramp and in deep snow, and confirmed when it comes', async () => {
  const { text, seen } = await read({ seconds: 45, hand: (p) => p.game.ride.s > 172 && !p.game.learnt.jump && p.game.jump() });
  const ramp = text.findIndex((v) => v.startsWith('Ramp!'));
  assert.ok(ramp >= 0, text.join(' | '));
  assert.ok(text.indexOf('Jump!') > ramp);
  assert.ok(seen.some(([s, v]) => s > 300 && /jump/i.test(v)), seen.join(' | '));
});

test('after three jumps nobody is asked for one', async () => {
  let n = 0;
  const { seen } = await read({ hand: (p) => {
    if (p.game.ride.grounded && p.game.ride.s > 20 + n * 60 && n < 3) {
      p.game.jump();
      n++;
    }
  } });
  assert.ok(!seen.some(([s, v]) => s > 250 && /to jump/.test(v)), seen.join(' | '));
});
