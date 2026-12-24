// What once ended the page on a phone, held here so that it does not come back.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Mountain, furnish } from '../src/js/mountain.js';
import { Pace } from '../src/js/pace.js';
import { Guard, LAST, LEVELS, firstLevel, pictureBytes, pictureSize } from '../src/js/quality.js';
import { Renderer } from '../src/js/render.js';
import { Rider } from '../src/js/rider.js';
import { Puffs, Tracks } from '../src/js/snow.js';
import { lightAt } from '../src/js/light.js';
import { card } from '../testkit/card.js';

const MB = 1e6;
const PHONES = [[320, 568, 2], [390, 844, 3], [440, 956, 3], [956, 440, 3]];

function store(first = {}) {
  const m = new Map(Object.entries(first));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m };
}

test('a phone starts lighter than a computer, and every level is lighter than the one before', () => {
  assert.equal(firstLevel({ coarse: false, width: 1440, height: 900 }), 0);
  assert.equal(firstLevel({ coarse: true, width: 390, height: 844 }), 1);
  assert.equal(firstLevel({ coarse: true, width: 1024, height: 1366 }), 1);
  for (const [w, h, dpr] of PHONES) {
    const bytes = LEVELS.map((q) => pictureBytes(q, ...pictureSize(q, w, h, dpr)));
    for (let i = 1; i < bytes.length; i++) assert.ok(bytes[i] < bytes[i - 1]);
    assert.ok(bytes[1] < 60 * MB, `${(bytes[1] / MB).toFixed(0)} MB for the pictures of a frame at ${w} by ${h}`);
  }
});

test('no screen, however large, gets more dots than its level has', () => {
  for (const q of LEVELS)
    for (const [w, h] of [[390, 844], [1366, 1024], [3840, 2160], [0, 0]]) {
      const [a, b] = pictureSize(q, w, h, 3);
      assert.ok(a * b <= q.dots * 1.01 + 4 && a >= 2 && b >= 2);
    }
});

test('a page that was ended in front starts lower next time, step by step, and stops at the last level', () => {
  const s = store();
  const seen = Array.from({ length: 5 }, () => { // none says goodbye
    const g = new Guard(s, () => 5e12);
    return [g.open(1), g.tired];
  });
  // After the last level it waits for somebody to ask, or it would load and end for ever.
  assert.deepEqual(seen, [[1, false], [2, false], [LAST, false], [LAST, true], [LAST, true]]);
});

test('a page opened out of sight, or lowered there, and ended there did not fail', () => {
  const s = store();
  new Guard(s, () => 5e12).open(1, false);
  const g = new Guard(s, () => 5e12);
  assert.equal(g.open(1), 1);
  g.shown(false);
  g.lower(false);
  assert.equal(new Guard(s, () => 5e12).open(1), 2, 'lowered once, and not once more for being ended');
});

test('a page that was closed or put away is not taken for one that failed', () => {
  const s = store();
  for (let i = 0; i < 5; i++) {
    const g = new Guard(s, () => 5e12);
    assert.equal(g.open(1), 1);
    g.shown(false);
    g.shown(true);
    g.shown(false);
  }
});

test('a lower level is kept for a week, and then the full picture is tried again', () => {
  const s = store();
  let now = 5e12;
  new Guard(s, () => now).open(1);
  const second = new Guard(s, () => now);
  assert.equal(second.open(1), 2);
  second.shown(false);
  for (let day = 1; day < 7; day++) {
    now += 864e5;
    const g = new Guard(s, () => now);
    assert.equal(g.open(1), 2, `day ${day}`);
    g.shown(false);
  }
  now += 2 * 864e5;
  assert.equal(new Guard(s, () => now).open(1), 1);
});

test('without a memory of its own, or with a broken one, the page still opens', () => {
  assert.equal(new Guard(null).open(1), 1);
  assert.equal(new Guard({ getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } }).open(0), 0);
  for (const bad of ['', 'null', '7', '{"level":"x","at":9e12}', '{']) assert.equal(new Guard(store({ 'downwhale.guard': bad }), () => 9e12).open(1), 1);
});

test('a phone that saves power shows thirty pictures a second, and keeps its sharpness', () => {
  const p = new Pace();
  for (let i = 0; i < 3000; i++) p.frame(1 / 30);
  assert.equal(p.scale, 1);
  for (let i = 0; i < 200; i++) p.frame(1 / 60);
  assert.equal(p.held, false, 'it must notice when the saving is over');
});

test('a phone that needs fewer dots for sixty gets there, though the screen shows only thirty until then', () => {
  const p = new Pace();
  for (let i = 0; i < 1000; i++) p.frame(0.004 + 0.019 * p.scale ** 2 > 1 / 60 ? 1 / 30 : 1 / 60);
  assert.ok(!p.held && p.scale < 0.87, `${p.scale}`);
});

test('a phone that is really too slow still gets fewer dots', () => {
  const p = new Pace();
  for (let i = 0; i < 3000; i++) p.frame(0.005 + 0.033 * p.scale ** 2);
  assert.ok(p.scale < 0.75, `${p.scale}`);
});

const mountain = new Mountain();
while (!mountain.bake(400));
const things = furnish(mountain);

function open(level, [w, h]) {
  const { gl, count } = card();
  const canvas = { getContext: () => gl, clientWidth: w, clientHeight: h };
  globalThis.window = { devicePixelRatio: 3 };
  const r = new Renderer(canvas, LEVELS[level]);
  for (const _ of r.build(mountain, things));
  const rider = new Rider();
  rider.pose({ pos: [0, 1140, 0], up: [0, 1, 0], forward: [0, 0, -1], vel: [0, 0, 0], lean: 0, crouch: 0, air: 0 }, 1 / 60);
  const frame = () => r.frame({
    eye: [0, 1143, 6], look: [0, 1141, -9], fov: 1, roll: 0, s: 0, light: lightAt(0, 1143), time: 1, rider, tracks: new Tracks(), puffs: new Puffs(), look0: rider.origin, fade: 0,
  });
  frame();
  return { r, count, canvas, frame };
}

test('on a phone the whole page takes little of the graphics card, and nothing goes there in one large piece', () => {
  const { count } = open(1, PHONES[1]);
  console.log(`phone: ${(count.now / MB).toFixed(0)} MB on the card, largest piece ${(count.largest / MB).toFixed(1)} MB`);
  assert.ok(count.peak < 95 * MB, `${(count.peak / MB).toFixed(0)} MB`);
  assert.ok(count.largest < 8 * MB, `${(count.largest / MB).toFixed(1)} MB at once`);
});

test('turning the phone, changing the sharpness and going to the background leave nothing behind', () => {
  const { r, count, canvas, frame } = open(1, PHONES[1]);
  const before = count.now;
  for (let i = 0; i < 6; i++) {
    [canvas.clientWidth, canvas.clientHeight] = [canvas.clientHeight, canvas.clientWidth];
    r.scale = i % 2 ? 1 : 0.7;
    frame();
  }
  assert.equal(count.now, before);
  r.rest();
  assert.ok(count.now < before - 20 * MB, 'the pictures of a frame are given back');
  frame();
  assert.equal(count.now, before);
});

test('the shapes of the ride do not grow on the way: a second build registers nothing twice', () => {
  const before = mountain.obstacles.length;
  open(2, PHONES[1]);
  assert.equal(mountain.obstacles.length, before);
});

test('a second of powder makes no more than it has room for', () => {
  const p = new Puffs();
  const from = [1, 2, 3];
  for (let i = 0; i < 3000; i++) p.add(from, [0, 1, 0], 0.1, 0.5 + (i % 7) / 10, 0.5);
  p.update(1 / 60);
  assert.ok(p.count <= 900 && p.count > 0);
  assert.deepEqual(from, [1, 2, 3], 'the place it came from does not move along');
  for (let i = 0; i < 120; i++) p.update(1 / 60);
  assert.equal(p.count, 0);
});
