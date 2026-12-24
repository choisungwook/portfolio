// Sound that comes back after another app was in front. The context is a make-believe one with the
// faults that were reported of Safari on phones, see testkit/audio.js.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Sound } from '../src/js/sound.js';
import { Context, made, world } from '../testkit/audio.js';
import { openPage, ready } from '../testkit/page.js';

async function playing(fault, needsTouch = false) {
  made.length = 0;
  Object.assign(world, { fault, needsTouch, gesture: false });
  globalThis.window = { AudioContext: Context };
  const s = new Sound();
  const settle = async (ms = 1200) => {
    for (let t = 0; t < ms; t += 50) {
      for (const c of made) if (c.state === 'running' && !c.stuck) c.went += 0.05;
      mock.timers.tick(50);
      for (let i = 0; i < 5; i++) await Promise.resolve();
    }
  };
  const touch = async (ms) => {
    world.gesture = true; // only as long as the browser is telling of it
    s.touched();
    world.gesture = false;
    await settle(ms ?? 1200);
  };
  const away = async () => {
    s.hush();
    s.ctx.leave();
    await settle(300);
    if (fault === 'silent') s.ctx.state = 'running'; // what it says when it is back
    s.back();
    await settle();
  };
  s.start();
  await touch();
  assert.ok(s.ctx.heard);
  return { s, away, touch, settle };
}

for (const fault of ['silent', 'interrupted', 'pending'])
  for (const needsTouch of [false, true])
    test(`${fault}${needsTouch ? ', and only a touch may wake it' : ''}: heard again after another app, every time`, async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      try {
        const { s, away, touch } = await playing(fault, needsTouch);
        for (let i = 0; i < 4; i++) {
          await away();
          if (needsTouch) await touch();
          assert.ok(s.ctx.heard, `silent after ${i + 1} times away`);
        }
        assert.equal(made.length, 1, 'no new context was needed');
      } finally {
        mock.timers.reset();
      }
    });

test('a context that cannot be woken is replaced by the touch after the one that failed', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { s, away, touch } = await playing('broken');
    await away();
    assert.ok(!s.ctx.heard);
    await touch();
    assert.ok(!s.ctx.heard);
    await touch();
    assert.ok(s.ctx.heard);
    assert.equal(made.length, 2);
    assert.equal(made[0].state, 'closed');
    await touch();
    await touch();
    assert.equal(made.length, 2, 'and no more after that');
  } finally {
    mock.timers.reset();
  }
});

test('a touch in the middle of a ride leaves sound that is well alone', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { s, touch } = await playing('silent');
    let stopped = 0;
    s.ctx.suspend = async () => void stopped++;
    for (let i = 0; i < 5; i++) await touch(200);
    assert.equal(stopped, 0);
  } finally {
    mock.timers.reset();
  }
});

test('while the page is hidden nothing is woken', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { s, settle } = await playing('silent');
    s.back();
    s.hush();
    await settle();
    assert.equal(s.ctx.state, 'suspended');
  } finally {
    mock.timers.reset();
  }
});

test('put to sleep on a page that is seen, as when the picture is lost, it does not wake by itself', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { s, settle } = await playing('interrupted');
    s.hush();
    await s.ctx.onstatechange();
    await settle();
    assert.equal(s.ctx.state, 'suspended');
    s.back();
    await settle();
    assert.ok(s.ctx.heard);
    s.ctx.state = 'interrupted'; // a call comes in and ends, and the page was in front all the time
    s.ctx.onstatechange();
    await settle();
    assert.equal(s.ctx.state, 'running');
  } finally {
    mock.timers.reset();
  }
});

test('one that came to itself in the meantime is not replaced', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { s, away, touch, settle } = await playing('broken');
    await away();
    await touch();
    assert.ok(s.dead);
    Object.assign(s.ctx, { stuck: false, state: 'running', heard: true }); // the call is over
    await settle();
    await touch();
    assert.equal(made.length, 1);
    assert.ok(!s.dead);
  } finally {
    mock.timers.reset();
  }
});

test('replaced in the middle of waking, it still listens for the next interruption', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { s, settle } = await playing('interrupted');
    s.back();
    s.renew();
    await settle();
    assert.equal(s.waking, false);
    s.ctx.state = 'interrupted';
    s.ctx.onstatechange();
    assert.equal(s.ctx.state, 'running');
  } finally {
    mock.timers.reset();
  }
});

/** The page with sound in it, on the ride. */
async function riding() {
  made.length = 0;
  Object.assign(world, { fault: 'silent', needsTouch: false });
  const p = await openPage({ audio: Context });
  await ready(p);
  p.frames(60);
  p.key('Space');
  p.win.fire('pointerup');
  assert.equal(p.game.state, 'ride');
  return { p, s: p.game.sound };
}

test('in the page: coming back, each kind of touch and the sound button all reach the sound', async () => {
  const { p, s } = await riding();
  const calls = [];
  const spy = (name) => {
    const real = s[name];
    s[name] = function (...a) {
      calls.push(name);
      return real.apply(this, a);
    };
  };
  for (const name of ['hush', 'back', 'touched', 'renew']) spy(name);
  p.look(false);
  p.look(true);
  assert.deepEqual(calls, ['hush', 'back']);
  for (const what of ['pointerup', 'touchend', 'keydown']) {
    calls.length = 0;
    p.win.fire(what, { code: 'KeyQ' });
    assert.deepEqual(calls, ['touched'], what);
  }
  calls.length = 0;
  p.win.fire('pageshow', { persisted: true });
  assert.deepEqual(calls, ['back']);
  const before = made.length;
  for (let i = 0; i < 3; i++) p.$('sound').fire('click');
  assert.equal(s.mode, 2);
  assert.equal(made.length, before + 1, 'all sound on makes a new context');
});

test('in the page: while the picture is lost nothing wakes the sound, and with the picture it is back', async () => {
  const { p, s } = await riding();
  p.lose();
  assert.ok(s.asleep);
  for (const what of ['keydown', 'pointerup', 'focus']) p.win.fire(what, { code: 'ArrowLeft' });
  p.look(true);
  assert.ok(s.asleep, 'woken behind the waiting screen');
  p.giveBack();
  await ready(p);
  assert.ok(!s.asleep);
});
