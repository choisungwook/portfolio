'use strict';

const test = require('node:test');
const assert = require('node:assert');
const I = require('../src/inspector.js');

function clip(id, assetId, linkGroup = null) {
  return { id, assetId, linkGroup, opacity: 1, volume: 1 };
}

const project = {
  assets: [
    { id: 'movie', kind: 'video', hasAudio: true },
    { id: 'still', kind: 'image', hasAudio: false },
  ],
  tracks: [
    { id: 'v1', kind: 'video', clips: [clip('v', 'movie', 'g1'), clip('still', 'still')] },
    { id: 'a1', kind: 'audio', clips: [clip('a', 'movie', 'g1')] },
  ],
};

test('a linked timeline selection exposes separate video and audio targets', () => {
  const fromVideo = I.clipTargets(project, 'v');
  assert.strictEqual(fromVideo.video.clip.id, 'v');
  assert.strictEqual(fromVideo.audio.clip.id, 'a');
  assert.strictEqual(I.activeTab(fromVideo), 'video');

  const fromAudio = I.clipTargets(project, 'a');
  assert.strictEqual(fromAudio.video.clip.id, 'v');
  assert.strictEqual(fromAudio.audio.clip.id, 'a');
  assert.strictEqual(I.activeTab(fromAudio), 'audio');
});

test('a video-only placement keeps its embedded audio in the audio tab', () => {
  const single = {
    assets: project.assets,
    tracks: [{ id: 'v1', kind: 'video', clips: [clip('v', 'movie')] }],
  };
  const targets = I.clipTargets(single, 'v');
  assert.strictEqual(targets.video.clip.id, 'v');
  assert.strictEqual(targets.audio.clip.id, 'v');
  assert.strictEqual(I.activeTab(targets, 'audio'), 'audio');
});

test('an image has a video tab and no audio tab', () => {
  const targets = I.clipTargets(project, 'still');
  assert.strictEqual(targets.video.clip.id, 'still');
  assert.strictEqual(targets.audio, null);
  assert.strictEqual(I.activeTab(targets, 'audio'), 'video');
});

const target = (kind) => ({ track: { kind }, clip: {} });

test('a layer shows only its own group, with a title for its kind', () => {
  const text = { content: { kind: 'text' } };

  assert.deepStrictEqual(I.availableTabs({ item: text, targets: null, transition: null }), ['video']);
  assert.equal(I.inspectorTitle({ item: text, subtitle: false, targets: null }), 'Text');
  assert.equal(I.inspectorTitle({ item: text, subtitle: true, targets: null }), 'Subtitle');
  assert.equal(I.inspectorTitle({ item: { content: { kind: 'shape' } }, targets: null }), 'Shape');
  assert.equal(
    I.inspectorTitle({ item: { content: { kind: 'videoOverlay' } }, targets: null }),
    'Picture in Picture',
  );
});

test('a clip shows the groups it carries, and a transition adds its own', () => {
  const video = target('video');
  const audio = target('audio');

  assert.deepStrictEqual(
    I.availableTabs({ item: null, targets: { selected: video, video, audio }, transition: null }),
    ['video', 'audio'],
  );
  assert.deepStrictEqual(
    I.availableTabs({ item: null, targets: { selected: audio, video: null, audio }, transition: null }),
    ['audio'],
  );
  assert.deepStrictEqual(
    I.availableTabs({ item: null, targets: { selected: video, video, audio: null }, transition: {} }),
    ['video', 'transition'],
  );
});

test('a clip is titled by the track it was selected on', () => {
  const video = target('video');
  const audio = target('audio');

  assert.equal(I.inspectorTitle({ item: null, targets: { selected: video, video, audio } }), 'Video clip');
  assert.equal(I.inspectorTitle({ item: null, targets: { selected: audio, video, audio } }), 'Audio clip');
});

test('nothing selected shows no groups and the plain title', () => {
  assert.deepStrictEqual(I.availableTabs({ item: null, targets: null, transition: null }), []);
  assert.equal(I.inspectorTitle({ item: null, subtitle: false, targets: null }), 'Inspector');
});

test('the subtitle shade round-trips between the style and the inspector', () => {
  assert.deepStrictEqual(I.subtitleShade(null), { on: false, color: '#0e1116', opacity: 85 });
  const background = I.subtitleBackground(true, '#0e1116', 85, 52);
  assert.deepStrictEqual(background, { color: '#0e1116d9', paddingX: 26, paddingY: 10, radius: 8 });
  assert.deepStrictEqual(I.subtitleShade(background), { on: true, color: '#0e1116', opacity: 85 });
  assert.strictEqual(I.subtitleBackground(false, '#000000', 50, 52), null);
  const kept = I.subtitleBackground(true, '#112233', 100, 80, { color: '#000000ff', paddingX: 28, paddingY: 10, radius: 8 });
  assert.deepStrictEqual(kept, { color: '#112233ff', paddingX: 28, paddingY: 10, radius: 8 });
});

// --- clip picture and loudness ------------------------------------------------

test('a clip without a picture reads as neutral, and a partial one is filled in', () => {
  assert.deepEqual(I.pictureOf({}), { flipH: false, flipV: false, brightness: 0, contrast: 0, saturation: 0 });
  const picture = I.pictureOf({ picture: { flipH: true, contrast: 0.4 } });
  assert.equal(picture.flipH, true);
  assert.equal(picture.contrast, 0.4);
  assert.equal(picture.saturation, 0);
  assert.equal(I.hasColor(picture), true);
  assert.equal(I.hasColor(I.pictureOf({ picture: { flipV: true } })), false);
});

test('a colour slider value is a number in -1..1', () => {
  assert.equal(I.colorValue('0.42'), 0.42);
  assert.equal(I.colorValue('7'), 1);
  assert.equal(I.colorValue('-7'), -1);
  assert.equal(I.colorValue('abc'), 0);
});

test('the loudness label shows the decibels a levelled clip gained or lost', () => {
  assert.equal(I.isLevelled({}), false);
  assert.equal(I.levelLabel({ gain: 1 }), '');
  assert.equal(I.levelLabel({ gain: 2 }), '+6.0 dB');
  assert.equal(I.levelLabel({ gain: 0.5 }), '-6.0 dB');
  assert.equal(I.isLevelled({ gain: 1.82 }), true);
  assert.equal(I.isLevelled({ gain: 1.0001 }), false);
});
