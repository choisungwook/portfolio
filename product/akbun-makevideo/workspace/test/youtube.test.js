'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Y = require('../src/youtube.js');

const view = (channels, configured = true) => ({ configured, channels });
const main = { id: 'UC1', title: 'Main', isDefault: false };
const brand = { id: 'UC2', title: 'Brand', isDefault: true };

test('the sheet shows one step: setup until a channel exists, then only the form', () => {
  assert.equal(Y.step(null), 'setup');
  assert.equal(Y.step(view([], false)), 'setup');
  assert.equal(Y.step(view([])), 'setup');
  assert.equal(Y.step(view([main])), 'form');
  assert.equal(Y.step(view([main]), { adding: true }), 'setup');
  assert.equal(Y.step(view([main]), { waiting: true }), 'waiting');
  assert.equal(Y.step(view([main]), { uploading: true }), 'progress');
  assert.equal(Y.step(view([main]), { finished: true }), 'progress');
});

test('the default channel is preselected unless another connected one was asked for', () => {
  assert.equal(Y.chosenChannel(view([main, brand])), 'UC2');
  assert.equal(Y.chosenChannel(view([main, brand]), 'UC1'), 'UC1');
  assert.equal(Y.chosenChannel(view([main, brand]), 'UC-gone'), 'UC2');
  assert.equal(Y.chosenChannel(view([main])), 'UC1');
  assert.equal(Y.chosenChannel(view([])), '');
});

test('fields are checked against YouTube limits before anything is sent', () => {
  const ok = { path: '/a.mp4', title: 'Episode', description: '', tags: '' };
  assert.equal(Y.problem(ok), '');
  assert.match(Y.problem({ ...ok, path: '' }), /Choose the video/);
  assert.match(Y.problem({ ...ok, title: '  ' }), /title/);
  assert.equal(Y.problem({ ...ok, title: '가'.repeat(100) }), '');
  assert.match(Y.problem({ ...ok, title: '가'.repeat(101) }), /100/);
  assert.match(Y.problem({ ...ok, description: 'd'.repeat(5001) }), /5,000/);
  assert.match(Y.problem({ ...ok, description: 'a > b' }), /< or >/);
  assert.match(Y.problem({ ...ok, tags: Array.from({ length: 6 }, (_, i) => `${i}${'t'.repeat(98)}`).join(',') }), /500/);
});

test('tags are split on commas, trimmed and deduplicated', () => {
  assert.deepEqual(Y.parseTags(' ai , video,, ai ,ltx 2'), ['ai', 'video', 'ltx 2']);
  assert.deepEqual(Y.parseTags(''), []);
});

test('chapters come from named markers and follow YouTube rules', () => {
  const markers = [
    { frame: 1800, name: 'Build' },
    { frame: 0, name: 'Intro' },
    { frame: 450, name: '' },
    { frame: 900, name: 'Setup' },
  ];
  assert.deepEqual(Y.chapters(markers, 30, 3000), { text: '0:00 Intro\n0:30 Setup\n1:00 Build', problem: '' });
  assert.match(Y.chapters(markers.slice(0, 2), 30, 3000).problem, /three/);
  assert.match(Y.chapters([{ frame: 30, name: 'a' }, ...markers.slice(0, 1), markers[3]], 30, 3000).problem, /start/);
  assert.match(Y.chapters([...markers, { frame: 1950, name: 'Short' }], 30, 3000).problem, /“Build” is shorter/);
  assert.match(Y.chapters(markers, 30, 1900).problem, /“Build” is shorter/);
});

test('chapters past an hour use hour timestamps on every line', () => {
  const markers = [{ frame: 0, name: 'A' }, { frame: 600, name: 'B' }, { frame: 3600 * 30 + 150, name: 'C' }];
  assert.equal(Y.chapters(markers, 30, 0).text, '0:00:00 A\n0:00:20 B\n1:00:05 C');
});

test('adding chapters twice replaces the first list', () => {
  const once = Y.withChapters('About this video.\n', '0:00 Intro\n0:30 Setup\n1:00 Build');
  assert.equal(once, 'About this video.\n\n0:00 Intro\n0:30 Setup\n1:00 Build');
  assert.equal(Y.withChapters(once, '0:00 Intro\n0:40 Setup\n1:00 Build'), 'About this video.\n\n0:00 Intro\n0:40 Setup\n1:00 Build');
  assert.equal(Y.withChapters('', '0:00 A'), '0:00 A');
});

test('progress reads in megabytes and percent', () => {
  assert.deepEqual(Y.progressText(0, 0), { percent: 0, text: '0.0 MB of 0.0 MB — 0%' });
  assert.deepEqual(Y.progressText(52428800, 104857600), { percent: 50, text: '50.0 MB of 100.0 MB — 50%' });
  assert.match(Y.progressText(1, 3 * 1024 ** 3).text, /of 3\.00 GB/);
});

test('the result says what YouTube made the video, not what was asked', () => {
  const asked = { title: 'Ep 1', channel: 'Brand', privacy: 'public' };
  assert.equal(
    Y.doneText({ ok: true, privacy: 'public' }, asked),
    '“Ep 1” is on Brand as Public. YouTube is still processing it.',
  );
  assert.match(Y.doneText({ ok: true, privacy: 'private' }, asked), /as Private\. You asked for Public; YouTube made it Private\./);
  assert.equal(Y.doneText({ ok: false, message: 'YouTube answered 403: quota' }, asked), 'YouTube answered 403: quota');
});
