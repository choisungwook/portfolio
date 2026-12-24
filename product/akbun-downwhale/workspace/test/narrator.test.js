// The storyteller: the right line at the right moment, silence between, and script, recordings and words alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { FINISH } from '../src/js/mountain.js';
import { LINES, Narrator, SILENCE } from '../src/js/narrator.js';
import { openPage, ready } from '../testkit/page.js';

const here = (path) => new URL(path, import.meta.url);
const still = { jump: 99, trick: 99, bump: 99 };
const at = (more) => ({ state: 'ride', since: 30, s: 300, still: 0, penguin: false, ago: still, ...more });

/** Seconds of an MP3 without variable rate, from its frames. */
function seconds(bytes) {
  const RATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  let i = 0, n = 0;
  if (bytes.toString('latin1', 0, 3) === 'ID3') i = 10 + ((bytes[6] << 21) | (bytes[7] << 14) | (bytes[8] << 7) | bytes[9]);
  while (i + 4 < bytes.length) {
    if (bytes[i] !== 0xff || (bytes[i + 1] & 0xe0) !== 0xe0) { i++; continue; }
    const rate = RATES[bytes[i + 2] >> 4];
    i += Math.floor((72 * rate * 1000) / 24000) + ((bytes[i + 2] >> 1) & 1);
    n++;
  }
  return (n * 576) / 24000;
}

test('script, recordings, length and words belong together', () => {
  const script = JSON.parse(readFileSync(here('../voice/lines.json'), 'utf8'));
  assert.deepEqual(Object.keys(script.lines).sort(), LINES.map((l) => l.name).sort());
  assert.deepEqual(readdirSync(here('../src/voice')).sort(), LINES.map((l) => `${l.name}.mp3`).sort());
  let bytes = 0;
  for (const l of LINES) {
    assert.equal(script.lines[l.name].text, l.text);
    assert.match(l.ko, /[가-힣].*[.?]$/);
    const file = readFileSync(here(`../src/voice/${l.name}.mp3`));
    bytes += file.length;
    assert.ok(Math.abs(seconds(file) - l.secs) < 0.25, `${l.name}: ${seconds(file).toFixed(2)} s, not ${l.secs}`);
  }
  assert.ok(bytes < 400_000, `${bytes} bytes`);
  assert.ok(existsSync(here('../voice/speak.py')));
});

test('each line has its moment, and none is said on the title', () => {
  const moments = {
    start: at({ s: 20 }), tree: at({ ago: { ...still, bump: 1 } }), trick: at({ ago: { ...still, trick: 1 } }), breach: at({ ago: { ...still, jump: 1 } }),
    narrows: at({ s: 420 }), slow: at({ s: 540, still: 1 }), penguin: at({ s: 680, penguin: true }), halfway: at({ s: 860, still: 1 }), wood: at({ s: 1000 }),
    lights: at({ s: 1250 }), home: at({ state: 'arrived', since: 2, s: FINISH }), again: at({ state: 'lift', since: 2 }),
  };
  for (const [name, j] of Object.entries(moments)) {
    const said = [];
    new Narrator((n) => said.push(n)).update(j, 1 / 60);
    assert.deepEqual(said, [name]);
    new Narrator((n) => said.push(n)).update({ ...j, state: 'title' }, 1 / 60);
    assert.equal(said.length, 1);
  }
});

test('one line at a time, with silence after it, and a moment that has passed is let go', () => {
  const said = [];
  let clock = 0;
  const n = new Narrator((name) => said.push([name, clock]));
  for (; clock < 40; clock += 1 / 60) n.update(at({ s: 20 + clock * 25, ago: { ...still, bump: clock < 3 ? 1 : 99 } }), 1 / 60);
  for (let i = 1; i < said.length; i++) {
    const before = LINES.find((l) => l.name === said[i - 1][0]);
    assert.ok(said[i][1] - said[i - 1][1] > before.secs + SILENCE - 0.1, `${said[i][0]} came too soon`);
  }
  assert.equal(new Set(said.map(([name]) => name)).size, said.length);
  assert.ok(!said.some(([name]) => name === 'tree'), 'the tree was long behind');
});

test('the story is told again in the next ride, and the jokes are not', () => {
  const said = [];
  const n = new Narrator((name) => said.push(name));
  const wait = () => { for (let i = 0; i < 700; i++) n.update(at({ state: 'title' }), 1 / 60); };
  for (let ride = 0; ride < 2; ride++) {
    n.begin();
    n.update(at({ s: 20 }), 1 / 60);
    wait();
    n.update(at({ ago: { ...still, jump: 1 } }), 1 / 60);
    wait();
  }
  assert.deepEqual(said, ['start', 'breach', 'start']);
});

test('the words are on the page while a line is said, in the language of the browser, and gone after it', () => {
  for (const korean of [false, true]) {
    const shown = [];
    const n = new Narrator(() => {}, (text) => shown.push(text), korean);
    for (let i = 0; i < 400; i++) n.update(at({ s: 20 }), 1 / 60);
    assert.deepEqual(shown, [korean ? LINES[0].ko : LINES[0].text, '']);
  }
});

test('a whole ride in the page: the story in its order, and never two at once', async () => {
  const p = await openPage();
  await ready(p);
  p.frames(60);
  p.key('Space');
  const heard = [];
  let last = null;
  p.frames(60 * 105, () => {
    const now = p.game.teller.line;
    if (now && now !== last) heard.push(now);
    if (p.game.ride.s > 172 && !p.game.learnt.jump) p.game.jump();
    last = now;
    assert.equal(p.$('line').classList.contains('on'), Boolean(now));
  });
  assert.equal(p.game.state, 'arrived');
  const order = LINES.map((l) => l.name);
  for (const must of ['start', 'narrows', 'slow', 'halfway', 'lights', 'home']) assert.ok(heard.includes(must), `${must} is missing in ${heard}`);
  const story = heard.filter((name) => !LINES.find((l) => l.name === name).joke);
  assert.deepEqual(story, order.filter((name) => story.includes(name)));
  assert.ok(heard.length >= 7 && heard.length <= 11, `${heard}`);
});
