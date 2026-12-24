import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { Fingers } from '../src/js/fingers.js';
import { Guide } from '../src/js/guide.js';
import { hands, Journey } from '../src/js/journey.js';
import { Longing, MOST, WORLDS } from '../src/js/sky.js';
import { WORDS, pick, spell } from '../src/js/words.js';
import { ground, pilot, play } from './pilot.js';

const page = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');

test('both languages say the same things', () => {
  assert.deepEqual(Object.keys(WORDS.en).sort(), Object.keys(WORDS.ko).sort());
  for (const [, key] of page.matchAll(/data-(?:say|label)="([^"]+)"/g)) assert.ok(WORDS.en[key], key);
  assert.equal(pick('ko-KR'), WORDS.ko);
  assert.equal(pick('fr'), WORDS.en);
  assert.equal(spell('{Hold [space]|Hold the button} & go', false), 'Hold <kbd>space</kbd> &amp; go');
  assert.equal(spell('{Hold [space]|Hold the button} & go', true), 'Hold the button &amp; go');
});

test('every id the scripts look for is on the page', () => {
  for (const f of ['main', 'hud'])
    for (const [, id] of readFileSync(new URL(`../src/js/${f}.js`, import.meta.url), 'utf8').matchAll(/\$\('([^']+)'\)/g)) assert.match(page, new RegExp(`id="${id}"`), id);
});

test('every module is asked for at once, not one after another', () => {
  const asked = [...page.matchAll(/<link rel="modulepreload" href="js\/([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(asked.sort(), readdirSync(new URL('../src/js/', import.meta.url)).filter((f) => f.endsWith('.js')).sort());
});

test('the page says something before any other file is here', () => {
  assert.doesNotMatch(page, /rel="stylesheet"/, 'a style sheet that comes late or never leaves the page in pieces');
  assert.match(page, /<style>[\s\S]*#wait \{[\s\S]*<\/style>[\s\S]*<div id="wait"[\s\S]*<script>[\s\S]*<script type="module" src="js\/main.js" onerror="lost\(\)">/);
  assert.match(readFileSync(new URL('../src/js/main.js', import.meta.url), 'utf8'), /^window\.onesixth = /m, 'the sign that the page has started');
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  for (const lang of ['en', 'ko']) {
    const p = { textContent: '' }, timers = [], cleared = [];
    const window = { document: { querySelector: () => p }, location: { search: `?lang=${lang}` }, navigator: { language: 'fr' }, URLSearchParams, setTimeout: (f, ms) => timers.push([f, ms]), clearTimeout: (id) => cleared.push(id) };
    window.window = window;
    runInNewContext(script, window);
    assert.equal(p.textContent, WORDS[lang].wait);
    const [[late, ms]] = timers;
    assert.ok(ms <= 10000);
    window.onesixth = {};
    late();
    assert.equal(p.textContent, WORDS[lang].wait, 'a page that has started says nothing about the connection');
    delete window.onesixth;
    late();
    const slow = p.textContent;
    assert.match(slow, lang === 'ko' ? /연결이 느려/ : /connection is slow/);
    window.lost();
    assert.notEqual(p.textContent, slow);
    assert.deepEqual(cleared, [1], 'the news that a file is lost must stay');
  }
});

test('the hints lead the whole way round', () => {
  const guide = new Guide(), said = [], j = new Journey(ground), hand = hands();
  let t0 = 0;
  play(300, {
    j,
    how: (_, h) => {
      pilot(j, h, { beat: said.includes('beat') });
      if (t0 < 4) Object.assign(h, { push: 0, turn: 0, tip: 0 });
      if (j.mode === 'moon' && j.since < 5) h.plant = false;
      Object.assign(hand, h);
    },
    each: (t) => {
      t0 = t;
      const key = guide.say(j, hand, 1 / 60);
      if (key && key !== said.at(-1)) said.push(key);
      if (key) assert.ok(WORDS.en[key], key);
      guide.teach(j, 1 / 60);
      for (const k in guide.lesson) assert.ok(guide.lesson[k] >= 0 && guide.lesson[k] <= 1, k);
      return !(j.launches && j.mode === 'drift' && j.since > 10);
    },
  });
  for (const key of ['push', 'fall', 'flag', 'run', 'beat', 'good', 'light', 'hold', 'let', 'back', 'after']) assert.ok(said.includes(key), `${key} is missing from ${said}`);
});

test('no hint nags: the way ahead silences one, and time the others', () => {
  const guide = new Guide(), seen = {};
  play(330, {
    how: (j, h) => {
      Object.assign(h, { push: 1, turn: 0, tip: 0, jump: false, run: j.mode === 'moon' ? 1 : 0 });
      seen.hand = h;
    },
    each: (t, cam, j) => {
      const key = guide.say(j, seen.hand, 1 / 60);
      seen[key] = (seen[key] ?? 0) + 1 / 60;
      if (t < 30) seen.early = seen.turn;
    },
  });
  assert.ok(seen.early < 6 && seen.turn < 10.1, `turn for ${seen.early} s with the Moon ahead, ${seen.turn} s in all`);
  assert.ok(seen.beat > 5 && seen.beat < 26, `beat for ${seen.beat} s`);
  assert.ok(seen.light > 5 && seen.light < 15, `light for ${seen.light} s`);
});

test('the formula is on the screen while the Moon pulls you in, and gone once you run', () => {
  const guide = new Guide();
  let falling = 0;
  const j = play(160, {
    each: (t, cam, j) => {
      guide.teach(j, 1 / 60);
      if (j.mode === 'fall' && j.since > 5) falling = guide.lesson.law;
      return !(j.mode === 'moon' && j.since > 14);
    },
  });
  assert.equal(j.mode, 'moon');
  assert.ok(falling > 0.95);
  assert.ok(guide.lesson.law < 0.05);
});

test('far worlds grow a little when you fly at them and are never reached', () => {
  const l = new Longing(), j = { mode: 'drift', fwd: WORLDS[0].dir, thrust: 1 };
  let last = 1;
  for (let i = 0; i < 60 * 600; i++) {
    l.update(j, 1 / 60);
    assert.ok(l.grown[0] >= last && l.grown[0] <= MOST);
    last = l.grown[0];
  }
  assert.ok(last > 1.5);
  j.thrust = 0;
  for (let i = 0; i < 60 * 120; i++) l.update(j, 1 / 60);
  assert.ok(l.grown[0] < 1.05, 'it slips away again');
  assert.ok(l.reach > 0.9, 'and a hand goes out to it');
});

test('one finger steers, another pushes, and lifting them ends it', () => {
  const f = new Fingers();
  f.down(1, 100, 500);
  assert.deepEqual(f.move(1, 110, 440), [10, -60]);
  assert.ok(f.run === 1 && f.turn === 0);
  f.move(1, 180, 440);
  assert.ok(f.turn === 1);
  assert.equal(f.pushing, false);
  f.down(2, 300, 500);
  assert.equal(f.move(2, 310, 500), null, 'the second finger does not steer');
  assert.ok(f.pushing);
  f.up(2);
  f.press(3);
  assert.ok(f.pushing);
  f.rest();
  assert.ok(f.run === 0 && f.turn === 0, 'a drag from the fall does not start a run');
  f.up(3);
  f.up(1);
  assert.ok(!f.pushing && f.run === 0);
});
