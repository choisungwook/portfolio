'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRendererProjectUi } = require('../src/renderer-project-ui.js');
const T = require('../src/time.js');
const L = require('../src/timeline.js');

function panel() {
  const nodes = {};
  const el = id => nodes[id] ??= { replaceChildren() {}, options: [], add(option) { this.options.push(option); } };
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
    dom: new Proxy({}, { get: (nodes, id) => nodes[id] ??= { style: {} } }),
    refresh() {}, reportError(error) { throw error; },
  });
  ui.setRuntime({ preview: { pause() {}, setVisible() {} } });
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

test('a section between markers sets the length, the file name and the request, and is never offered for upload', async t => {
  const { state, el, ui } = panel();
  global.Option = function Option(text, value) { return { text, value }; };
  const asked = {};
  global.window = { api: {
    pickRenderOutput: async (file) => { asked.file = file; return file; },
    startRender: async (...args) => { asked.args = args; },
  } };
  t.after(() => { delete global.window; delete global.Option; });
  el('rs-range').options.push({ text: 'Whole timeline', value: '' });
  state.project.markers = [{ frame: 6, name: 'Title' }, { frame: 18, name: '' }];
  ui.fillRenderSheet();
  assert.equal(el('rs-range').options.length, 4);
  assert.match(el('rs-range').options[2].text, /Title/);
  assert.match(el('rs-summary').textContent, /0:00:01:00 long · fits YouTube Shorts/);
  el('rs-range').value = '1';
  ui.fillRenderSummary();
  assert.match(el('rs-summary').textContent, /0:00:00:12 long/);
  await ui.startRender('480p');
  assert.match(asked.file, /-6-18\.mp4$/);
  assert.deepEqual(asked.args.slice(3), [7, { start: 6, end: 18 }]);
  ui.onRenderDone({ ok: true, partial: true, path: '/edits/part.mp4' });
  assert.equal(el('render-upload').hidden, true);
  assert.equal(state.lastRender, undefined);
});
