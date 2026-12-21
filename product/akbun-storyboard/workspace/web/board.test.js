'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { connector, gapAt, frameAt, sceneAt } = require('./board.js');

test('a line to the right is a curve, any other line goes around the cards', () => {
  const right = connector({ x: 0, y: 0 }, { x: 400, y: 0 });
  assert.deepEqual(right.mid, { x: 360, y: 90 });
  assert.match(right.d, /C/);
  const wrap = connector({ x: 1600, y: 0 }, { x: 0, y: 440 });
  assert.equal(wrap.mid.y, 380, 'between the rows: below the first card, above the next section label');
  const level = connector({ x: 400, y: 0 }, { x: 0, y: 0 });
  assert.equal(level.mid.y, -60, 'over the top when both are in one row');
  const up = connector({ x: 0, y: 880 }, { x: 0, y: 0 });
  assert.equal(up.mid.y, 820);
  for (const l of [right, wrap, level, up]) assert.doesNotMatch(l.d, /NaN|undefined/);
});

test('a card dropped near a line lands in the closest gap', () => {
  const gaps = [{ after: 1, mid: { x: 360, y: 90 } }, { after: 2, mid: { x: 760, y: 90 } }];
  assert.equal(gapAt({ x: 190, y: 10 }, gaps).after, 1);
  assert.equal(gapAt({ x: 610, y: 0 }, gaps).after, 2);
  assert.equal(gapAt({ x: 0, y: 600 }, gaps), null);
});

test('preview follows keyframes', () => {
  const k = (at, zoom, easing, more) => ({ at, zoom, x: 0.5, y: 0.5, easing, caption: '', media_id: null, ...more });
  const scene = { media_id: 1, keyframes: [k(1, 1, 'linear'), k(3, 2, 'hold', { media_id: 7, caption: 'c' }), k(4, 5, 'linear')] };
  assert.deepEqual(frameAt(scene, 0.5), { media_id: 1, zoom: 1, x: 0.5, y: 0.5, caption: '' });
  assert.equal(frameAt(scene, 2).zoom, 1.5);
  assert.equal(frameAt(scene, 3.9).zoom, 2, 'hold keeps the value until the next keyframe');
  assert.equal(frameAt(scene, 9).zoom, 5);
  assert.equal(frameAt(scene, 9).media_id, 7, 'an image stays until another one replaces it');
  assert.equal(frameAt({ media_id: 4 }, 1).media_id, 4);
});

test('project time maps to a scene', () => {
  const scenes = [{ id: 1, start: 0, dur: 2 }, { id: 2, start: 2, dur: 0 }, { id: 3, start: 2, dur: 3 }];
  assert.equal(sceneAt(scenes, 1.5).scene.id, 1);
  assert.deepEqual([sceneAt(scenes, 2).scene.id, sceneAt(scenes, 2).local], [3, 0]);
  assert.equal(sceneAt(scenes, 99).local, 3);
});
