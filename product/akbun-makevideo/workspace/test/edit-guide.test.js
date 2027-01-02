'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { clientGuide } = require('../mcp/edit-guide.cjs');

test('the editing guide names the caption background, track mute and transitions', () => {
  assert.match(clientGuide, /background:\{color/);
  assert.match(clientGuide, /setTrackFlags \{trackId,muted/);
  assert.match(clientGuide, /removeTransition \{transitionId\}/);
});
