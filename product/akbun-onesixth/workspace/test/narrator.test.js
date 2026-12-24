import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { Guide } from '../src/js/guide.js';
import { hands } from '../src/js/journey.js';
import { LINES, Narrator, SILENCE } from '../src/js/narrator.js';
import { Sound } from '../src/js/sound.js';
import { WORDS } from '../src/js/words.js';
import { pilot, play } from './pilot.js';

const file = (path) => new URL(path, import.meta.url);
const names = LINES.map((l) => l.name);

/** Plays and notes when each line begins and what else was on the screen. */
function listen(seconds, opt = {}) {
  const heard = [], guide = new Guide(), hand = hands();
  let now = 0;
  const n = new Narrator((name) => heard.push({ name, at: now }));
  const how = opt.how ?? pilot;
  play(seconds, {
    how: (j, h) => {
      how(j, h);
      Object.assign(hand, h);
    },
    each: (t, _, j) => {
      now = t;
      const hint = guide.say(j, hand, 1 / 60);
      n.update(j, 1 / 60);
      const shown = n.over(hint);
      if (hint === 'hold' || hint === 'let') assert.equal(shown, hint, 'the way to leave must not wait for the voice');
      return opt.until?.(j) !== true;
    },
  });
  return heard;
}

test('the whole way is told once, in order, with silence between', () => {
  const heard = listen(420);
  assert.deepEqual(heard.map((h) => h.name), names);
  for (let i = 1; i < heard.length; i++) {
    const gap = heard[i].at - heard[i - 1].at - LINES[i - 1].secs;
    assert.ok(gap > SILENCE - 0.1, `${heard[i].name} comes ${gap.toFixed(1)} s after ${heard[i - 1].name}`);
  }
});

test('a traveller who never plants the flag hears nothing about it', () => {
  const heard = listen(300, { how: (j, h) => {
    pilot(j, h);
    h.plant = false;
  } }).map((h) => h.name);
  assert.ok(!heard.includes('flag'));
  assert.ok(heard.includes('run') && heard.includes('ring') && heard.includes('leave'));
});

test('each line has a recording of its length, and the words on the screen are the words spoken', () => {
  const script = JSON.parse(readFileSync(file('../voice/lines.json'), 'utf8')).lines;
  assert.deepEqual(Object.keys(script), names);
  assert.deepEqual(readdirSync(file('../src/voice/')).sort(), names.map((n) => `${n}.mp3`).sort());
  let all = 0;
  for (const { name, secs } of LINES) {
    const bytes = statSync(file(`../src/voice/${name}.mp3`)).size;
    all += bytes;
    assert.ok(Math.abs(bytes / 8000 - secs) < 0.35, `${name} is ${(bytes / 8000).toFixed(1)} s long, not ${secs}`); // 64 kbit/s
    assert.equal(WORDS.en[`voice.${name}`], script[name].text);
    assert.ok(WORDS.ko[`voice.${name}`]);
  }
  assert.ok(all < 500e3, `${all} bytes of voice`);
});

/** As much of Web Audio as the voice needs. */
function speaker() {
  const s = new Sound(), started = [], stopped = [];
  s.ctx = {
    state: 'running',
    createBufferSource: () => {
      const n = { connect() {}, start: () => started.push(n.buffer), stop: () => stopped.push(n.buffer) };
      return n;
    },
    decodeAudioData: async (b) => {
      if (!b.byteLength) throw new Error('nothing in it');
      return b.byteLength;
    },
  };
  return { s, started, stopped };
}

test('one voice at a time, and a recording that is missing or broken harms nothing', async () => {
  const { s, started, stopped } = speaker();
  s.lines = { a: new ArrayBuffer(1), b: new ArrayBuffer(2), bad: new ArrayBuffer(0) };
  await s.speak('nothing');
  await s.speak('bad');
  assert.equal(s.saying, null);
  await s.speak('a');
  await s.speak('b');
  assert.deepEqual([started, stopped], [[1, 2], [1]]);
  await Promise.all([s.speak('a'), s.speak('b')]); // the first is overtaken while it is unpacked
  assert.deepEqual(started, [1, 2, 2]);
  s.silence();
  assert.equal(s.saying, null);
  assert.equal(s.lines.a.byteLength, 1, 'the packed bytes are kept for another journey');
});

test('recordings are fetched one after another, and a lost connection ends it quietly', async () => {
  const { s } = speaker(), asked = [], before = globalThis.fetch;
  globalThis.fetch = async (url) => {
    asked.push(url);
    if (asked.length === 3) throw new TypeError('offline');
    return { ok: asked.length !== 2, arrayBuffer: async () => new ArrayBuffer(4) };
  };
  try {
    await s.learn(['a', 'b', 'c', 'd']);
    assert.deepEqual([asked.length, Object.keys(s.lines)], [3, ['a']]);
    await s.learn(['a']);
    assert.equal(asked.length, 3, 'what is here is not fetched again');
  } finally {
    globalThis.fetch = before;
  }
});
