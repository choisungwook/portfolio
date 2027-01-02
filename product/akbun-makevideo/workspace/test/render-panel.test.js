'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDeliverUi, fileName } = require('../src/deliver-ui.js');
const T = require('../src/time.js');
const L = require('../src/timeline.js');

function page(api = {}) {
  const nodes = {};
  const el = (id) => nodes[id] ??= { value: '', replaceChildren() {}, options: [], add(option) { this.options.push(option); } };
  const state = {
    doc: { revision: 7 },
    path: '/edits/project.akbunvideo',
    boot: { ffmpeg: true },
    settings: { renderPreset: '480p' },
    project: {
      settings: { width: 1080, height: 1920 },
      timelineName: 'Short',
      timelines: { 'Timeline 1': {} },
      tracks: [{ kind: 'video', clips: [{ start: 0, in: 0, out: 24 }] }],
    },
  };
  let position = 0;
  const ui = createDeliverUi({
    api, el, state, L, T, rate: () => ({ num: 24, den: 1 }),
    projectName: () => 'Edit', projectDir: () => '/edits', baseName: (path) => path,
    reportError(error) { throw error; }, persistSettings() {}, openYoutube() {},
    getPreview: () => ({ position: () => position }),
  });
  global.Option = function Option(text, value) { return { text, value }; };
  el('rs-range').options.push({ value: '' }, { value: 'custom' });
  ui.fill();
  return { state, el, ui, seek: (frame) => { position = frame; } };
}

test('the page names the file after the timeline and sizes a portrait one', () => {
  const { el, ui } = page();
  assert.equal(el('rs-name').value, 'Edit - Short');
  assert.match(el('rs-summary').textContent, /480 × 854 .* fits YouTube Shorts/);
  assert.equal(el('rs-upscale').hidden, true);
  el('rs-preset').value = '4k';
  ui.summarize();
  assert.equal(el('rs-upscale').hidden, false);
});

test('a job carries the chosen range and the revision that was on screen', async () => {
  const asked = [];
  const { state, el, ui, seek } = page({ queueRender: async (...args) => asked.push(args) });
  await ui.add();
  state.project.markers = [{ frame: 6, name: 'Title' }, { frame: 18, name: '' }];
  ui.fill();
  assert.match(el('rs-range').options[3].text, /Title/);
  el('rs-range').value = '1';
  await ui.add();
  el('rs-range').value = 'custom';
  ui.summarize();
  seek(4);
  ui.mark('in');
  seek(9);
  ui.mark('out');
  await ui.add();
  assert.deepEqual(asked.map(([job]) => job.range), [null, { start: 6, end: 18 }, { start: 4, end: 10 }]);
  assert.equal(asked[0][0].path, '/edits/Edit - Short.mp4');
  assert.equal(asked[0][1], 7);
});

test('a refused job says why, and only a whole render is offered for upload', async () => {
  const { state, el, ui } = page({ queueRender: async () => { throw new Error('The timeline changed.'); } });
  await ui.add();
  assert.match(el('rs-problem').textContent, /timeline changed/);
  ui.onDone({ ok: true, partial: true, path: '/edits/part.mp4' });
  assert.equal(state.lastRender, undefined);
  ui.onDone({ ok: true, partial: false, path: '/edits/all.mp4' });
  assert.equal(state.lastRender, '/edits/all.mp4');
});

test('a typed name never becomes a folder', () => {
  assert.equal(fileName('a/b: cut.mp4'), 'a-b- cut.mp4');
  assert.equal(fileName('  '), 'render.mp4');
});
