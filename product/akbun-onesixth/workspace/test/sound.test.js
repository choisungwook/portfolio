// Safari on an iPhone loses the sound of a page that was left for another app, in several ways, and none of them
// is an error. The card here breaks in the same ways.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sound } from '../src/js/sound.js';

/** A stage with a clock of its own, and AudioContexts that can be broken. */
function stage(t, frail = true) {
  const made = [], timers = [];
  let now = 0;
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), connect: (x) => x, start() {}, stop() {} });
  class Context {
    constructor() {
      made.push(this);
      this.sampleRate = 800;
      this.state = 'running';
      this.destination = {};
      this.time = 0;
      this.calls = [];
      this.fault = '';
    }
    get currentTime() { return this.time; }
    /** What a listener would hear. */
    get heard() { return this.state === 'running' && !this.fault; }
    say(state) {
      this.state = state;
      this.onstatechange?.();
    }
    suspend() {
      this.calls.push('suspend');
      if (this.fault === 'deaf') return Promise.resolve();
      this.say('suspended');
      if (this.fault === 'mute until stopped') this.fault = 'half';
      return Promise.resolve();
    }
    resume() {
      this.calls.push('resume');
      if (this.fault === 'never answers' || this.fault === 'deaf') return new Promise(() => {});
      if (this.fault === 'half') this.fault = '';
      if (this.fault === 'slow') {
        timers.push([now + this.slow, () => this.say('running')]);
        return new Promise(() => {});
      }
      if (this.fault === 'answers late') {
        this.fault = 'answers the second time';
        return Promise.reject(new Error('interrupted'));
      }
      if (this.fault === 'answers the second time') this.fault = '';
      this.say('running');
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
    createGain() { return node(); }
    createBiquadFilter() { return node(); }
    createBufferSource() { return node(); }
    createOscillator() { return node(); }
    createBuffer(_, n, sampleRate) { return { sampleRate, getChannelData: () => new Float32Array(n) }; }
  }
  const before = [globalThis.window, globalThis.setTimeout];
  globalThis.window = { AudioContext: Context };
  globalThis.setTimeout = (f, ms) => timers.push([now + ms, f]);
  t.after(() => {
    [globalThis.window, globalThis.setTimeout] = before;
  });
  const wait = (ms) => {
    now += ms;
    for (const c of made) if (c.state === 'running' && c.fault !== 'clock stands') c.time += ms / 1000;
    for (const x of timers.splice(0).sort((a, b) => a[0] - b[0])) x[0] <= now ? x[1]() : timers.push(x);
  };
  const s = new Sound();
  s.frail = frail;
  s.start();
  wait(5000);
  return { s, made, wait, get now() { return made.at(-1); } };
}
/** Away for a while; the browser does something to the sound; back. */
const away = (st, breakIt) => {
  st.s.sleep();
  st.wait(20000);
  breakIt(st.now);
  st.s.back();
};

for (const [name, fault, state] of [
  ['it says it runs, and is silent until it is stopped', 'mute until stopped', 'running'],
  ['it stays interrupted', '', 'interrupted'],
  ['resume() fails the first time', 'answers late', 'suspended'],
])
  test(`back from another app, the sound returns by itself: ${name}`, (t) => {
    const st = stage(t);
    away(st, (c) => Object.assign(c, { fault, state }));
    st.wait(300);
    assert.ok(st.now.heard);
    st.wait(1000);
    st.s.touch();
    st.wait(1000);
    assert.ok(st.now.heard);
    assert.equal(st.made.length, 1, 'no new one was needed');
  });

for (const [name, fault, state] of [
  ['resume() never answers', 'never answers', 'suspended'],
  ['it says it runs, but its clock stands', 'clock stands', 'running'],
  ['it hears neither stop nor start', 'deaf', 'interrupted'],
])
  test(`back from another app, the next touch makes a new sound: ${name}`, (t) => {
    const st = stage(t);
    away(st, (c) => Object.assign(c, { fault, state }));
    st.wait(1100);
    st.s.touch();
    st.wait(100);
    assert.equal(st.made.length, 2);
    assert.equal(st.made[0].state, 'closed', 'a phone allows only a few');
    assert.ok(st.now.heard);
    st.s.touch();
    st.wait(2000);
    st.s.touch();
    assert.equal(st.made.length, 2, 'one new one is enough');
  });

test('a touch right after coming back stops and starts it once more', (t) => {
  const st = stage(t);
  away(st, () => {});
  st.now.calls.length = 0;
  st.wait(300);
  st.now.calls.length = 0;
  st.s.touch();
  assert.deepEqual(st.now.calls, ['suspend', 'resume']);
  st.now.calls.length = 0;
  st.s.touch();
  assert.deepEqual(st.now.calls, [], 'and then leaves it alone');
});

test('a telephone call in the middle of the game: the next touch brings the sound back', (t) => {
  const st = stage(t);
  st.now.say('interrupted');
  st.wait(9000);
  st.s.touch();
  st.wait(300);
  assert.ok(st.now.heard);
});

test('while the page is hidden nothing wakes it', (t) => {
  const st = stage(t);
  away(st, () => {});
  st.wait(100);
  st.s.sleep();
  st.wait(5000);
  st.s.touch();
  assert.equal(st.now.state, 'suspended');
  assert.equal(st.made.length, 1);
});

test('hidden again while a start is under way, it stays silent', (t) => {
  const st = stage(t);
  away(st, (c) => Object.assign(c, { fault: 'slow', slow: 60 }));
  st.wait(20);
  st.s.sleep();
  st.wait(1500);
  assert.equal(st.now.state, 'suspended');
});

test('a sound that comes back late is not cut off by the next touch', (t) => {
  const st = stage(t);
  away(st, (c) => Object.assign(c, { fault: 'slow', slow: 1300 }));
  st.wait(1100);
  st.wait(300);
  st.now.fault = '';
  st.wait(3000);
  st.s.touch();
  assert.equal(st.made.length, 1);
});

test('on a computer another tab costs nothing: no stop, no second start', (t) => {
  const st = stage(t, false);
  away(st, () => {});
  st.wait(2000);
  assert.ok(st.now.heard);
  st.now.calls.length = 0;
  st.s.touch();
  assert.deepEqual(st.now.calls, []);
});

test('switching the sound off and on after coming back makes a new one, for a silence that cannot be seen', (t) => {
  const st = stage(t);
  st.s.set(false);
  st.s.set(true);
  assert.equal(st.made.length, 1, 'nothing has happened to it, and a line may be speaking');
  away(st, () => {});
  st.wait(2000);
  st.now.fault = 'mute';
  st.s.set(false);
  assert.equal(st.made.length, 1);
  st.s.set(true);
  assert.equal(st.made.length, 2);
  assert.ok(st.now.heard);
  st.s.set(true);
  assert.equal(st.made.length, 2);
});

test('the page tells the sound about leaving, coming back and touches', () => {
  const main = readFileSync(new URL('../src/js/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(document\.hidden\) \{[^}]*sound\.sleep\(\);/);
  assert.match(main, /\} else \{\s*if \(!title\) sound\.back\(\);/);
  assert.match(main, /'pageshow', \(e\) => \{\s*if \(e\.persisted && !title\) sound\.back\(\);/);
  assert.match(main, /'touchend', \(\) => !title && sound\.touch\(\)/);
  assert.match(main, /if \(!title\) sound\.touch\(\);/);
});
