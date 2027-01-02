'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { freeName, moveToBin, timelineNames } = require('../src/media-pool-ui.js');
const { fontChoice } = require('../src/inspector.js');

test('a file dragged to a bin leaves the one it was in', () => {
  const bins = { Audio: ['a', 'b'], Clips: ['c'] };
  assert.deepEqual(moveToBin(bins, ['a'], 'Clips'), [
    { op: 'setBin', name: 'Audio', assetIds: ['b'] },
    { op: 'setBin', name: 'Clips', assetIds: ['c', 'a'] },
  ]);
  assert.deepEqual(moveToBin(bins, ['c'], ''), [{ op: 'setBin', name: 'Clips', assetIds: [] }]);
});

test('new names skip the ones in use, and timelines list in number order', () => {
  assert.equal(freeName(['Bin', 'Bin 2'], 'Bin'), 'Bin 3');
  assert.deepEqual(
    timelineNames({ timelineName: 'Timeline 2', timelines: { 'Timeline 10': {}, 'Timeline 1': {} } }),
    ['Timeline 1', 'Timeline 2', 'Timeline 10'],
  );
});

test('the font lists show the saved weight, and name a font that is not installed', () => {
  const fonts = [{ name: 'Gothic', faces: [{ value: 'Gothic', label: 'Regular' }, { value: 'Gothic-Bold', label: 'Bold' }] }];
  const bold = fontChoice(fonts, 'Gothic-Bold');
  assert.deepEqual([bold.family, bold.value, bold.families], ['Gothic', 'Gothic-Bold', ['sans-serif', 'Gothic']]);
  const missing = fontChoice(fonts, 'Elsewhere');
  assert.deepEqual([missing.family, missing.faces[0].label], ['Elsewhere', 'Not installed']);
  assert.equal(fontChoice([], 'Elsewhere').faces[0].label, 'Regular', 'nothing is missing before the list loads');
});
