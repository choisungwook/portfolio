'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { createWorkspaceLayout, sizeAfter, trackScale, SPLITS } = require('../src/workspace-layout.js');

test('a pane follows its handle and stops at its limits', () => {
  const pool = SPLITS['split-pool'];
  assert.strictEqual(sizeAfter(pool, 400, 50, 1500), 450);
  assert.strictEqual(sizeAfter(pool, 400, -900, 1500), 240);
  assert.strictEqual(sizeAfter(pool, 400, 900, 1500), 600);
  // The side panel and the timeline grow towards the left and the top.
  assert.strictEqual(sizeAfter(SPLITS['split-side'], 280, -20, 1500), 300);
  assert.strictEqual(sizeAfter(SPLITS['split-lower'], 300, 40, 800), 260);
  assert.strictEqual(sizeAfter(SPLITS['split-monitors'], 500, 100, 1000), 0.6);
});

test('a track height that was never saved, or is broken, is the normal height', () => {
  assert.strictEqual(trackScale(undefined), 1);
  assert.strictEqual(trackScale('x'), 1);
  assert.strictEqual(trackScale(9), 3);
});

test('saved sizes come back, and reset returns to the stylesheet', () => {
  const properties = {};
  const node = { addEventListener() {} };
  const document = {
    documentElement: { style: {
      setProperty: (name, value) => { properties[name] = value; },
      removeProperty: (name) => { delete properties[name]; },
    } },
    getElementById: () => node,
  };
  let stored = JSON.stringify({ 'split-pool': 500, 'split-monitors': 0.3, tracks: 2 });
  const storage = { getItem: () => stored, setItem: (_, value) => { stored = value; } };
  const layout = createWorkspaceLayout({ document, storage, slider: { addEventListener() {} }, onChange() {} });
  layout.wire();
  assert.strictEqual(properties['--pool-width'], '500px');
  assert.strictEqual(properties['--source-share'], '0.3');
  assert.strictEqual(properties['--lane-video'], '124px');
  layout.reset();
  assert.deepStrictEqual(properties, { '--lane-video': '62px', '--lane-audio': '56px' });
  assert.deepStrictEqual(JSON.parse(stored), { tracks: 1 });
});
