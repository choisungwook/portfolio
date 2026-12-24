// Four languages that say the same, and a page that has nothing to say in only one of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLACES } from '../src/js/mountain.js';
import { LINES } from '../src/js/narrator.js';
import { LANGUAGES, WORDS, pick, spell } from '../src/js/words.js';
import { openPage, ready } from '../testkit/page.js';

const page = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/js/main.js', import.meta.url), 'utf8');

test('every language says the same things, for keys, fingers and the body', () => {
  assert.deepEqual(Object.keys(WORDS).sort(), Object.keys(LANGUAGES).sort());
  const parts = (text) => ({
    forms: [...text.matchAll(/\{([^}]*)\}/g)].map(([, f]) => f.split('|').length), keys: (text.match(/\[[^\]]+\]/g) ?? []).sort(),
    fill: text.split('$').length, bold: text.split('*').length,
  });
  for (const lang in WORDS) {
    assert.deepEqual(Object.keys(WORDS[lang]).sort(), Object.keys(WORDS.en).sort(), lang);
    for (const [key, text] of Object.entries(WORDS[lang])) {
      assert.ok(text.trim(), `${lang} ${key}`);
      assert.deepEqual(parts(text), parts(WORDS.en[key]), `${lang} ${key}`);
      for (const n of parts(text).forms) assert.equal(n, 3);
      for (const way of [0, 1, 2]) assert.doesNotMatch(spell(text, way, '7'), /[{}[\]*$|]|undefined/, `${lang} ${key}`);
    }
  }
  for (const l of LINES) assert.ok(WORDS.en[`voice.${l.name}`]);
  for (const k of PLACES.keys()) assert.ok(WORDS.en[`place${k}`]);
});

test('hints can be read in a moment', () => {
  const long = { ko: 24, ja: 24, zh: 18, en: 40 };
  for (const lang in WORDS)
    for (const key of ['carve', 'jump', 'ramp', 'grab', 'jumped', 'again'])
      for (const way of [0, 1, 2]) {
        const text = spell(WORDS[lang][key], way).replace(/<[^>]+>/g, '');
        assert.ok(text.length <= long[lang], `${lang} ${key}: ${text}`);
      }
});

test('the page asks for words that there are, and holds none of its own', () => {
  const keys = [...page.matchAll(/data-(?:say|label)="([^"]+)"/g)].map(([, key]) => key);
  assert.ok(keys.length > 20);
  for (const key of keys) assert.ok(WORDS.en[key], key);
  const own = page.slice(page.indexOf('<body>')).replace(/<script>[\s\S]*?<\/script>/g, '').replace(/<kbd>[^<]*<\/kbd>/g, '').replace(/<[^>]+>/g, ' ');
  assert.equal(own.trim(), '');
  for (const [, key] of main.matchAll(/\b(?:say|said|caption|lesson)\('([^']+)'/g)) assert.ok(WORDS.en[key], key);
});

test('a visitor meets Korean, unless the address or the last visit says otherwise', () => {
  assert.match(page, /<html lang="ko">/);
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  const visit = (search, kept) => {
    const p = {}, html = {};
    const document = { documentElement: html, querySelector: () => p };
    const localStorage = { getItem: () => { if (kept === Error) throw new Error('no'); return kept ?? null; } };
    new Function('document', 'location', 'localStorage', script)(document, { search }, localStorage);
    assert.equal(p.textContent, WORDS[html.lang].wait);
    return html.lang;
  };
  assert.deepEqual([visit(''), visit('', 'ja'), visit('?lang=zh', 'ja'), visit('?lang=xx'), visit('', Error)], ['ko', 'ja', 'zh', 'ko', 'ko']);
  assert.equal(pick('fr'), 'ko');
});

test('another language is chosen on the title, holds for the ride and is kept', async () => {
  const p = await openPage();
  await ready(p);
  p.$('langs').fire('click', { target: { lang: 'ja' } });
  assert.equal(p.kept.get('downwhale.lang'), 'ja');
  assert.equal(p.doc.documentElement.lang, 'ja');
  p.frames(60);
  p.key('Space');
  for (let i = 0; i < 600 && !p.game.teller.line; i++) p.frames(1);
  assert.equal(p.$('map').querySelector('span').textContent, WORDS.ja.place0);
  assert.match(p.$('map').querySelector('b').textContent, /^残り\d+%$/);
  assert.equal(p.game.teller.line, 'start');
  assert.equal(p.$('line').textContent, WORDS.ja['voice.start']);
});

test('the open list of languages has the keys, and the ride does not start by them', async () => {
  const p = await openPage();
  await ready(p);
  p.frames(60);
  const focused = [];
  p.$('langs').hidden = true;
  p.$('langs').children = Object.keys(LANGUAGES).map((lang) => ({ focus() { p.doc.activeElement = this; focused.push(lang); } }));
  p.$('lang').focus = () => focused.push('button');
  p.$('lang').fire('click');
  assert.equal(p.$('langs').hidden, false);
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'Space', 'KeyA']) p.key(key);
  assert.deepEqual(focused, ['ko', 'en', 'ko', 'zh']);
  p.$('view').fire('pointerdown', { pointerId: 1, clientX: 5, clientY: 5 });
  assert.equal(p.game.state, 'title');
  p.key('Escape');
  assert.equal(p.$('langs').hidden, true);
  assert.equal(focused.at(-1), 'button');
  p.key('Space');
  assert.equal(p.game.state, 'ride');
});
