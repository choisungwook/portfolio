// Sound that comes back after another app was in front. The make-believe context has the faults that were reported
// of Safari on phones: it says "running" and is silent, its promises never settle, or its clock stands still.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Sound } from '../src/js/sound.js';

const made = [];
const world = { gesture: false, fault: 'silent' };
class Context {
  constructor() {
    Object.assign(this, { sampleRate: 100, state: 'suspended', heard: false, went: 0, stuck: false, destination: {} });
    made.push(this);
  }
  get currentTime() { return this.went; }
  /** Another app is in front, then this one again. */
  leave() {
    this.heard = false;
    if (world.fault === 'interrupted') this.state = 'interrupted';
    if (world.fault === 'broken') this.stuck = true;
  }
  suspend() {
    if (world.fault === 'pending') return new Promise(() => {});
    if (this.state !== 'closed') this.state = 'suspended';
    return Promise.resolve();
  }
  resume() {
    if (this.stuck) return Promise.reject(new Error('interrupted'));
    if (this.state === 'running' && world.fault !== 'pending') return Promise.resolve(); // it thinks all is well
    if (world.needsTouch && !world.gesture) return new Promise(() => {});
    this.state = 'running';
    this.heard = true;
    return Promise.resolve();
  }
  close() { this.state = 'closed'; this.heard = false; return Promise.resolve(); }
  createBuffer(n, length) { return { getChannelData: () => new Float32Array(length) }; }
}
const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = () => {
  const n = { gain: param(), frequency: param(), Q: param(), threshold: param(), ratio: param(), detune: param(), start() {}, stop() {}, connect: (to) => to };
  return n;
};
for (const what of ['Gain', 'DynamicsCompressor', 'Convolver', 'BufferSource', 'BiquadFilter', 'Oscillator']) Context.prototype[`create${what}`] = node;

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
    world.gesture = true;
    s.touched();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    await settle(ms ?? 1200);
    world.gesture = false;
  };
  const away = async () => {
    s.hush();
    s.ctx.leave();
    await settle(300);
    if (fault === 'silent') s.ctx.state = 'running'; // what it says when it is back
    s.back();
    await settle();
  };
  world.gesture = true;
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
