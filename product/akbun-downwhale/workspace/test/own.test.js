// The page may be used commercially because all of it is made here. This fails when something from outside
// comes in: a font, a picture, a sound, a library or an address. If one is wanted, write its licence into
// wiki/rights.md first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { LINES } from '../src/js/narrator.js';

const src = new URL('../src/', import.meta.url).pathname;
const voice = new Set(LINES.map((l) => join(src, 'voice', `${l.name}.mp3`)));
const files = readdirSync(src, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));

test('only our own code, style, one drawn icon, one picture of the game and the recorded voice are sent', () => {
  assert.ok(files.length > 20);
  for (const f of files) assert.ok(['.js', '.css', '.html'].includes(extname(f)) || f === join(src, 'icon.svg') || f === join(src, 'share.jpg') || voice.has(f), f);
});

test('no font, no data from elsewhere, no address but the names of standards', () => {
  for (const f of files) {
    if (extname(f) === '.jpg') continue;
    const text = readFileSync(f, 'utf8');
    assert.ok(!/@font-face|@import|FontFace|src\s*:\s*url|data:(font|image|audio)/i.test(text), f);
    for (const [url] of text.matchAll(/https?:\/\/[^\s"'`)]+/g)) assert.match(url, /^(http:\/\/www\.w3\.org|https:\/\/downwhale\.akbun\.com)\//, `${f}: ${url}`);
  }
});

test('modules come from here', () => {
  for (const f of files.filter((name) => extname(name) === '.js'))
    for (const [, from] of readFileSync(f, 'utf8').matchAll(/(?:^|\n)\s*(?:(?:import|export)[^'"\n]*\bfrom|import)\s*['"]([^'"]+)['"]/g)) assert.match(from, /^\.\/[a-z]+\.js$/, `${f}: ${from}`);
});

test('letters are drawn with what the device has', () => {
  const [, families] = readFileSync(join(src, 'style.css'), 'utf8').match(/font-family:\s*([^;]+);/);
  assert.equal(families, 'ui-rounded, system-ui, sans-serif');
});
