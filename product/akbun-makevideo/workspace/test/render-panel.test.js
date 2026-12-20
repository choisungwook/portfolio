'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererProjectUi } = require('../src/renderer-project-ui.js');
const T = require('../src/time.js');
const L = require('../src/timeline.js');

function panel() {
  const nodes = {};
  const el = id => nodes[id] ??= { replaceChildren() {} };
  const state = {
    doc: { revision: 7 },
    path: '/edits/project.akbunvideo',
    boot: { session: 'cutA', ffmpeg: true },
    settings: { renderPreset: '480p' },
    rendering: false,
    project: {
      settings: { width: 1080, height: 1920 },
      tracks: [{ kind: 'video', clips: [{ start: 0, in: 0, out: 24 }] }],
    },
  };
  const ui = createRendererProjectUi({
    el, state, L, T, rate: () => ({ num: 24, den: 1 }),
    projectName: () => 'Edit', projectDir: () => '/edits',
  });
  ui.fillRenderSheet();
  return { state, el, ui };
}

test('the render panel identifies the session, edit and portrait review output', () => {
  const { el, ui } = panel();
  assert.equal(el('rs-session').textContent, 'cutA');
  assert.equal(el('rs-project').textContent, 'Edit · r7');
  assert.match(el('rs-summary').textContent, /480 × 854 · 24 fps/);
  assert.equal(el('rs-upscale').hidden, true);
  el('rs-preset').value = '4k';
  ui.fillRenderSummary();
  assert.equal(el('rs-upscale').hidden, false);
});

test('a new document during output selection cannot be exported by the old dialog', async t => {
  const { state, ui } = panel();
  const messages = [];
  global.window = { api: {
    pickRenderOutput: async () => {
      state.doc = { revision: 8 };
      return '/edits/test.mp4';
    },
    message: text => messages.push(text),
  } };
  t.after(() => { delete global.window; });
  await ui.startRender('480p');
  assert.equal(state.rendering, false);
  assert.match(messages[0], /project changed/);
});
