// What a phone can bear. Safari on an iPhone closes a page that takes too much memory, without a word.
import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import vm from 'node:vm';
import { Dust } from '../src/js/dust.js';
import { context } from '../src/js/gl.js';
import { Guide } from '../src/js/guide.js';
import { MOST_DOTS, Pace, size } from '../src/js/pace.js';
import { Renderer } from '../src/js/render.js';
import { SHADERS } from '../src/js/shaders.js';
import { Longing } from '../src/js/sky.js';
import { Suit } from '../src/js/suit.js';
import { ground, play } from './pilot.js';
import { card } from './stub-gl.js';

const MB = 1e6;
const make = () => {
  const { gl, books } = card(), r = new Renderer(gl, ground);
  for (const _ of r.make());
  return { r, books };
};
const { r, books } = make();
v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc');

test('everything on the card stays small', () => {
  assert.ok(books.textures < 26 * MB, `${(books.textures / MB).toFixed(1)} MB of textures`);
  assert.ok(books.buffers < 5 * MB, `${(books.buffers / MB).toFixed(1)} MB of buffers`);
  assert.ok(books.largest < 2 * MB, `${(books.largest / MB).toFixed(1)} MB in one piece`);
});

test('no frame makes anything, and none is too heavy', () => {
  const suit = new Suit(), dust = new Dust(ground), longing = new Longing(), guide = new Guide(), made = books.made, seen = new Set();
  let most = 0, draws = 0, frames = 0, after = 0;
  const s = { suit, dust, longing, lesson: guide.lesson, width: 780, height: 1688, clock: 0, wave: 0, byFlag: false };
  play(230, {
    each: (t, cam, j) => {
      Object.assign(s, { j, cam, clock: t });
      guide.teach(j, 1 / 60);
      suit.reach = longing.update(j, 1 / 60);
      suit.pose(j, 1 / 60);
      dust.update(j, 1 / 60);
      if (!j.air && j.mode === 'moon' && frames % 30 === 0) dust.kick(j.pos, j.vel, 3), dust.print(j, 1);
      if (frames++ % 6) return;
      books.draws = books.triangles = 0;
      r.frame(s, 1 / 60);
      seen.add(j.mode);
      most = Math.max(most, books.triangles);
      draws = Math.max(draws, books.draws);
      if (frames === 1801) gc(), (after = process.memoryUsage().heapUsed);
    },
  });
  gc();
  const grown = process.memoryUsage().heapUsed - after;
  assert.equal(seen.size, 4);
  assert.equal(books.made, made, 'a frame made a buffer or a texture');
  assert.ok(most < 420000, `${most} triangles`);
  assert.ok(draws < 45, `${draws} draws`);
  assert.ok(grown < 0.6 * MB, `${(grown / MB).toFixed(2)} MB kept after ${frames} frames`);
  assert.ok([...suit.bones].every(Number.isFinite));
});

test('after Safari takes the card away, the same ground builds everything again', () => {
  const again = make();
  assert.equal(again.books.textures, books.textures);
  assert.equal(again.books.buffers, books.buffers);
});

test('a phone never gets more dots than it can carry', () => {
  for (const [w, h, ratio] of [[390, 844, 3], [440, 956, 3], [932, 430, 3], [1024, 1366, 2]]) {
    const [x, y] = size(w, h, ratio, true);
    assert.ok(x * y <= MOST_DOTS.phone * 1.01, `${x} by ${y}`);
    assert.ok(Math.abs(x / y - w / h) < 0.01);
    assert.ok(x >= w * 0.9, 'and still at least one for each point of the page');
  }
});

test('slow frames lower the resolution, quick ones bring it back, and it does not swing for ever', () => {
  const p = new Pace();
  for (let i = 0; i < 40; i++) p.frame(0.03);
  assert.ok(p.scale < 1 && p.scale > 0.8);
  for (let i = 0; i < 3000; i++) p.frame(0.0166);
  assert.equal(p.scale, 1);
  for (let i = 0; i < 4000; i++) p.frame(0.05);
  assert.ok(p.scale > 0.4);
  const before = p.patience;
  assert.ok(before > 3000);
});

test('shaders are whole, and none has a flat value, which makes Safari copy index buffers', () => {
  let said = 0;
  context({ getContext: () => ({ getExtension: () => ({ FIRST_VERTEX_CONVENTION_WEBGL: 7, provokingVertexWEBGL: (v) => (said = v) }) }) });
  assert.equal(said, 7);
  for (const [name, pair] of Object.entries(SHADERS))
    for (const src of pair) {
      assert.ok(src.startsWith('#version 300 es'), name);
      assert.doesNotMatch(src, /undefined|NaN|\[object|\$\{/, name);
      assert.doesNotMatch(src, /\bflat\b/, name);
      assert.equal(src.split('{').length, src.split('}').length, name);
    }
});

test('the flag carries the word VICTORY and no emblem', () => {
  assert.deepEqual(books.words, ['VICTORY']);
  assert.equal(books.strokes, 0);
});
