'use strict';

const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/timeline.js');
const T = require('../src/time.js');

// What is left in timeline.js is the read side: what a redraw and a drag need
// between frames. Placing, moving, trimming and splitting are commands now and
// are tested in the makevideo-edit crate, which is the only thing that performs
// them. What is checked here is the half the page still answers on its own.
//
// Every project here is on the default 30, so a second is 30 frames and the
// numbers below read as frames throughout.

const VIDEO = { id: 'v', path: '/m/a.mp4', name: 'a.mp4', kind: 'video', durationMs: 10000, width: 1920, height: 1080, hasAudio: true };
const SILENT = { id: 's', path: '/m/s.mp4', name: 's.mp4', kind: 'video', durationMs: 8000, width: 1920, height: 1080, hasAudio: false };
const SOUND = { id: 'm', path: '/m/m.mp3', name: 'm.mp3', kind: 'audio', durationMs: 30000, width: 0, height: 0, hasAudio: true };
const STILL = { id: 'p', path: '/m/p.png', name: 'p.png', kind: 'image', durationMs: 0, width: 800, height: 600, hasAudio: false };

function clip(id, assetId, start, inPoint, outPoint, linkGroup) {
  return { id, assetId, start, in: inPoint, out: outPoint, volume: 1, opacity: 1, linkGroup: linkGroup || null };
}

function track(id, kind, name, clips) {
  return { id, kind, name, clips: clips || [], muted: false, hidden: false };
}

/** A document state as Rust hands it over, which is the only way the page ever
 *  gets one. */
function projectOf(assets, tracks, rate) {
  return {
    version: 2,
    settings: { width: 1920, height: 1080, rate: rate || T.fps(30) },
    assets: assets || [],
    tracks: tracks || [track('t1', 'video', 'V1'), track('t2', 'audio', 'A1')],
  };
}

test('the placeholder project is empty and on the defaults', () => {
  const project = L.blankProject();
  assert.deepStrictEqual(project.settings, { width: 1920, height: 1080, rate: T.fps(30) });
  assert.deepStrictEqual(project.tracks, []);
  assert.deepStrictEqual(project.assets, []);
  assert.deepStrictEqual(project.transitions, []);
});

test('the realtime source count includes active PIP video layers', () => {
  const videoTrack = track('t1', 'video', 'V1', [clip('c1', 'v', 0, 0, 300)]);
  videoTrack.visualItems = [{
    id: 'p1',
    start: 30,
    duration: 60,
    content: { kind: 'videoOverlay', assetId: 'v' },
  }];
  const project = projectOf([VIDEO], [videoTrack]);
  assert.strictEqual(L.videoSourceCountAt(project, 29), 1);
  assert.strictEqual(L.videoSourceCountAt(project, 30), 2);
  assert.strictEqual(L.videoSourceCountAt(project, 90), 1);
  videoTrack.hidden = true;
  assert.strictEqual(L.videoSourceCountAt(project, 30), 0);
});

test('dissolves count their extra decoder and resolve the selected boundary by playhead', () => {
  const videoTrack = track('t1', 'video', 'V1', [
    clip('c1', 'v', 0, 0, 60),
    clip('c2', 'v', 60, 60, 120),
    clip('c3', 'v', 120, 120, 180),
  ]);
  const project = projectOf([VIDEO], [videoTrack]);
  project.transitions = [
    { id: 'x1', trackId: 't1', fromClipId: 'c1', toClipId: 'c2', duration: 15 },
    { id: 'x2', trackId: 't1', fromClipId: 'c2', toClipId: 'c3', duration: 10 },
  ];

  assert.strictEqual(L.videoSourceCountAt(project, 44), 1);
  assert.strictEqual(L.videoSourceCountAt(project, 45), 2);
  assert.strictEqual(L.videoSourceCountAt(project, 59), 2);
  assert.strictEqual(L.videoSourceCountAt(project, 60), 1);
  assert.strictEqual(L.transitionForClip(project, 'c2', 50).id, 'x1');
  assert.strictEqual(L.transitionForClip(project, 'c2', 115).id, 'x2');
  assert.strictEqual(L.transitionForClip(project, 'c2').id, 'x2');
  assert.strictEqual(L.transitionMaxDuration(project, project.transitions[0]), 60);
});

test('a track only takes what it can play', () => {
  const video = track('t1', 'video', 'V1');
  const audio = track('t2', 'audio', 'A1');
  assert.strictEqual(L.canAccept(video, VIDEO), true);
  assert.strictEqual(L.canAccept(video, STILL), true);
  assert.strictEqual(L.canAccept(video, SOUND), false);
  // The sound of a take without its picture is a normal thing to want.
  assert.strictEqual(L.canAccept(audio, VIDEO), true);
  assert.strictEqual(L.canAccept(audio, SILENT), false);
  assert.strictEqual(L.canAccept(audio, SOUND), true);
  assert.strictEqual(L.canAccept(audio, STILL), false);
  // A lane under the pointer with nothing to drop on it.
  assert.strictEqual(L.canAccept(video, null), false);
});

test('the shortest clip is never shorter than the minimum on any rate', () => {
  // Rounding to the nearest frame would give 2 frames at 23.976, which is
  // 0.083s — under the length that was decided to be grabbable.
  for (const rate of T.STANDARD_RATES) {
    const frames = L.minClipFrames(rate);
    assert.ok(
      T.framesToSeconds(frames, rate) >= L.MIN_CLIP_SECONDS,
      `${T.rateLabel(rate)} gave ${frames} frames`
    );
  }
  assert.strictEqual(L.minClipFrames(T.ntsc(24)), 3);
  assert.strictEqual(L.minClipFrames(T.fps(30)), 3, 'a tenth of a second of 30');
});

test('a hidden track does not stretch the timeline', () => {
  const second = track('t3', 'video', 'V2', [clip('c2', 'v', 900, 0, 300)]);
  const project = projectOf([VIDEO], [track('t1', 'video', 'V1', [clip('c1', 'v', 0, 0, 300)]), second]);
  assert.strictEqual(L.projectDurationFrames(project), 1200);
  second.hidden = true;
  assert.strictEqual(L.projectDurationFrames(project), 300);
});

test('the first vertical video turns a default FHD project vertical', () => {
  const project = projectOf([], [track('t1', 'video', 'V1')]);
  const vertical = { ...VIDEO, width: 2160, height: 3840 };
  assert.deepStrictEqual(
    L.settingsForFirstVideo(project, vertical, { width: 1920, height: 1080 }),
    { width: 1080, height: 1920, rate: T.fps(30) }
  );
});

test('first-video sizing preserves an explicit project shape and an active edit', () => {
  const vertical = { ...VIDEO, width: 2160, height: 3840 };
  const custom = projectOf([], [track('t1', 'video', 'V1')]);
  custom.settings.width = 1080;
  custom.settings.height = 1080;
  assert.strictEqual(
    L.settingsForFirstVideo(custom, vertical, { width: 1920, height: 1080 }),
    null
  );

  const active = projectOf(
    [VIDEO],
    [track('t1', 'video', 'V1', [clip('c1', 'v', 0, 0, 300)])]
  );
  assert.strictEqual(
    L.settingsForFirstVideo(active, vertical, { width: 1920, height: 1080 }),
    null
  );
});

test('first-video sizing keeps the default long edge and uses even dimensions', () => {
  const project = projectOf([], [track('t1', 'video', 'V1')]);
  const oddAspect = { ...VIDEO, width: 1001, height: 1999 };
  const settings = L.settingsForFirstVideo(project, oddAspect, { width: 1920, height: 1080 });
  assert.strictEqual(settings.height, 1920);
  assert.strictEqual(settings.width % 2, 0);
  assert.ok(settings.width < settings.height);
});

test('a muted audio track drops out of the length too', () => {
  const audio = track('t2', 'audio', 'A1', [clip('c1', 'm', 0, 0, 900)]);
  const project = projectOf([SOUND], [audio]);
  assert.strictEqual(L.projectDurationFrames(project), 900);
  audio.muted = true;
  assert.strictEqual(L.projectDurationFrames(project), 0);
});

test('edit points combine enabled track clip boundaries in order', () => {
  const hidden = track('t3', 'video', 'V2', [clip('c3', 'v', 15, 0, 30)]);
  hidden.hidden = true;
  const audio = track('t2', 'audio', 'A1', [clip('c2', 'm', 60, 0, 60)]);
  audio.muted = true;
  const project = projectOf(
    [VIDEO, SOUND],
    [track('t1', 'video', 'V1', [clip('c1', 'v', 0, 0, 60)]), audio, hidden]
  );
  assert.deepStrictEqual(L.editPoints(project), [0, 60]);
});

test('a target track limits previous and next edit navigation', () => {
  const project = projectOf(
    [VIDEO, SOUND],
    [
      track('t1', 'video', 'V1', [clip('c1', 'v', 0, 0, 60)]),
      track('t2', 'audio', 'A1', [clip('c2', 'm', 30, 0, 60)]),
    ]
  );
  assert.strictEqual(L.previousEditPoint(project, 60.4, null), 60);
  assert.strictEqual(L.nextEditPoint(project, 59.6, null), 60);
  assert.strictEqual(L.previousEditPoint(project, 80, 't2'), 30);
  assert.strictEqual(L.nextEditPoint(project, 30, 't2'), 90);
  assert.strictEqual(L.nextEditPoint(project, 90, 't2'), null);
});

test('a hidden target track contributes no edit points', () => {
  const hidden = track('t1', 'video', 'V1', [clip('c1', 'v', 0, 0, 60)]);
  hidden.hidden = true;
  const project = projectOf([VIDEO], [hidden]);
  assert.deepStrictEqual(L.editPoints(project, 't1'), []);
});

test('what is under the playhead knows which frame of the asset it is', () => {
  // A clip starting a second into the timeline and a second into the source.
  const project = projectOf([VIDEO], [track('t1', 'video', 'V1', [clip('c1', 'v', 60, 30, 300)])]);
  const active = L.clipsAt(project, 150);
  assert.strictEqual(active.length, 1);
  assert.strictEqual(active[0].sourceFrame, 120);
  assert.strictEqual(L.clipsAt(project, 99999).length, 0);
  // The end frame is exclusive, so the last frame of that clip is 329.
  assert.strictEqual(L.clipsAt(project, 330).length, 0);
  assert.strictEqual(L.clipsAt(project, 329).length, 1);
});

test('only an internal empty track range is a ripple-delete gap', () => {
  const lane = track('t1', 'video', 'V1', [
    clip('c1', 'v', 0, 0, 300),
    clip('c2', 'v', 600, 0, 300),
  ]);
  assert.deepStrictEqual(L.gapAt(lane, 450), { start: 300, end: 600 });
  assert.deepStrictEqual(L.gapAt(lane, 300), { start: 300, end: 600 });
  assert.strictEqual(L.gapAt(lane, 600), null, 'the next clip owns its start');
  assert.strictEqual(L.gapAt(lane, 50), null, 'a clip is not a gap');
  assert.strictEqual(L.gapAt(lane, 900), null, 'trailing space is not a gap');
});

test('the playhead snaps to the nearest edge inside the tolerance', () => {
  const project = projectOf([VIDEO], [track('t1', 'video', 'V1', [clip('c1', 'v', 120, 0, 300)])]);
  assert.strictEqual(L.snapTime(project, 122, 5), 120, 'to a clip start');
  assert.strictEqual(L.snapTime(project, 417, 5), 420, 'to a clip end');
  assert.strictEqual(L.snapTime(project, 210, 5), 210, 'nothing nearby');
  assert.strictEqual(L.snapTime(project, 2, 5), 0, 'zero is a target');
});

test('a tolerance of zero is the magnet turned off', () => {
  const project = projectOf([VIDEO], [track('t1', 'video', 'V1', [clip('c1', 'v', 120, 0, 300)])]);
  assert.strictEqual(L.snapTime(project, 122, 0), 122);
});

test('a dragged clip snaps by its tail as well as its head', () => {
  const project = projectOf(
    [VIDEO],
    [
      track('t1', 'video', 'V1', [clip('c1', 'v', 300, 0, 300)]),
      track('t3', 'video', 'V2', [clip('c2', 'v', 0, 0, 300)]),
    ]
  );
  // Dragging so the clip ends near the start of the other one: the tail is
  // what should stick, which means a start of 300 - 300 = 0.
  assert.strictEqual(L.snapClipStart(project, 4, 300, 6, { exceptClipId: 'c2' }), 0);
});

test('a clip is never snapped to itself', () => {
  const project = projectOf([VIDEO], [track('t1', 'video', 'V1', [clip('c1', 'v', 120, 0, 300)])]);
  assert.strictEqual(
    L.snapClipStart(project, 122, 300, 6, { exceptClipId: 'c1' }),
    122,
    'its own edges are not targets'
  );
});

test('the playhead is a snap target when the caller passes it in', () => {
  const project = projectOf([VIDEO], [track('t1', 'video', 'V1')]);
  assert.strictEqual(L.snapTime(project, 448, 5, { extra: [450] }), 450);
  assert.strictEqual(L.snapTime(project, 448, 5, { extra: [] }), 448);
});

test('finding by id reaches into every track', () => {
  const project = projectOf(
    [VIDEO, SOUND],
    [
      track('t1', 'video', 'V1', [clip('c1', 'v', 0, 0, 300)]),
      track('t2', 'audio', 'A1', [clip('c2', 'm', 0, 0, 900)]),
    ]
  );
  assert.strictEqual(L.findClip(project, 'c2').track.id, 't2');
  assert.strictEqual(L.findClip(project, 'gone'), null);
  assert.strictEqual(L.findTrack(project, 't1').name, 'V1');
  assert.strictEqual(L.findAsset(project, 'm').kind, 'audio');
  assert.deepStrictEqual(L.tracksOf(project, 'video').map((each) => each.id), ['t1']);
});

test('finding a marker reads the project marker list', () => {
  const project = projectOf([], []);
  project.markers = [{ id: 'm1', frame: 90, name: 'cut', color: '#e6a700' }];
  assert.strictEqual(L.findMarker(project, 'm1').frame, 90);
  assert.strictEqual(L.findMarker(project, 'gone'), null);
});

test('linked clips and a relink candidate are found across track kinds', () => {
  const video = clip('c1', 'v', 0, 0, 300, 'g1');
  const audio = clip('c2', 'v', 0, 0, 300, 'g1');
  const project = projectOf(
    [VIDEO],
    [track('t1', 'video', 'V1', [video]), track('t2', 'audio', 'A1', [audio])]
  );
  assert.deepStrictEqual(L.linkedClips(project, 'c1').map((entry) => entry.clip.id), ['c1', 'c2']);
  assert.strictEqual(L.relinkCandidate(project, 'c1'), null, 'already linked');
  video.linkGroup = null;
  audio.linkGroup = null;
  assert.strictEqual(L.relinkCandidate(project, 'c1').clip.id, 'c2');
  audio.start = 1;
  assert.strictEqual(L.relinkCandidate(project, 'c1'), null, 'out of sync');
});

test('a project on a broadcast rate counts its own frames', () => {
  const project = projectOf(
    [VIDEO],
    [track('t1', 'video', 'V1', [clip('c1', 'v', 0, 0, 300)])],
    T.ntsc(30)
  );
  // Ten seconds of source is 300 frames of 29.97 too — those frames are just
  // each a thousandth longer.
  assert.strictEqual(L.projectDurationFrames(project), 300);
  assert.strictEqual(T.framesToMillis(300, L.rateOf(project)), 10010);
});

test('a project with no rate in it is read as 30 rather than as nothing', () => {
  assert.deepStrictEqual(L.rateOf(null), T.fps(30));
  assert.deepStrictEqual(L.rateOf({}), T.fps(30));
});

test('the clock reads in frames, which is what a two frame trim is visible in', () => {
  assert.strictEqual(L.formatTimecode(0, T.fps(30)), '00:00:00:00');
  assert.strictEqual(L.formatTimecode(109837, T.fps(30)), '01:01:01:07');
  assert.strictEqual(L.formatTimecode(-5, T.fps(30)), '00:00:00:00');
});

test('a ruler label drops the hour and the frames when they are zero', () => {
  assert.strictEqual(L.formatRulerLabel(150, T.fps(30)), '00:00:05');
  assert.strictEqual(L.formatRulerLabel(153, T.fps(30)), '00:00:05:03');
  assert.strictEqual(L.formatRulerLabel(108000, T.fps(30)), '01:00:00');
});

test('ruler ticks stay far enough apart to read at any zoom', () => {
  const rate = T.fps(30);
  for (const pxPerSecond of [2, 10, 60, 200, 800]) {
    const step = L.tickStepFrames(pxPerSecond, rate);
    assert.ok(
      L.framesToPx(step, rate, pxPerSecond) >= 80 || step === 600 * 30,
      `${pxPerSecond}px/s gave ${step} frames`
    );
  }
});

test('pixels and frames convert both ways', () => {
  const rate = T.fps(30);
  assert.strictEqual(L.framesToPx(60, rate, 50), 100);
  assert.strictEqual(L.pxToFrames(100, rate, 50), 60);
});

test('a drag finds its lane from cached vertical boundaries', () => {
  const bounds = [
    { top: 100, bottom: 164 },
    { top: 164, bottom: 228 },
  ];
  assert.strictEqual(L.laneIndexAtY(bounds, 100), 0);
  assert.strictEqual(L.laneIndexAtY(bounds, 163.9), 0);
  assert.strictEqual(L.laneIndexAtY(bounds, 164), 1);
  assert.strictEqual(L.laneIndexAtY(bounds, 99), -1);
  assert.strictEqual(L.laneIndexAtY(bounds, 228), -1);
});

test('a trimmed clip reads only its source interval from the waveform', () => {
  const media = clip('c1', 'v', 900, 150, 450);
  assert.deepStrictEqual(L.waveformBucketRange(media, T.fps(30), 100), {
    first: 500,
    last: 1500,
  });
});

test('a clip with nothing left of it has no negative length', () => {
  assert.strictEqual(L.clipDuration(clip('c1', 'v', 0, 30, 10)), 0);
  assert.strictEqual(L.clipEnd(clip('c1', 'v', 100, 30, 10)), 100);
});

test('clip speed derives timeline length and source frame', () => {
  const fast = clip('c1', 'v', 10, 0, 120);
  fast.speed = 2;
  assert.equal(L.clipDuration(fast), 60);
  const project = projectOf([VIDEO], [track('V1', 'video', 'V1', [fast])]);
  assert.equal(L.clipsAt(project, 25)[0].sourceFrame, 30);
  fast.speed = -2;
  assert.equal(L.clipDuration(fast), 120);
  assert.equal(L.clipsAt(project, 25)[0].sourceFrame, 15);
});

test('keyframes use the outgoing easing and static values remain fallbacks', () => {
  const track = { keyframes: [
    { frame: 0, value: 0, easing: 'easeIn' },
    { frame: 10, value: 100, easing: 'linear' },
  ] };
  assert.equal(L.keyframeValue(track, 5, -1), 25);
  assert.equal(L.keyframeValue({ keyframes: [
    { frame: 0, value: 0, easing: 'hold' },
    { frame: 10, value: 100, easing: 'linear' },
  ] }, 10, -1), 100);
  assert.equal(L.keyframeValue(null, 5, 7), 7);
});

test('volume curves and fades share the timeline frame', () => {
  const audio = clip('a1', 'm', 0, 0, 20);
  audio.volume = 1;
  audio.fadeIn = 10;
  audio.fadeOut = 5;
  audio.volumeKeyframes = { keyframes: [
    { frame: 0, value: 0.5, easing: 'linear' },
    { frame: 10, value: 1, easing: 'linear' },
  ] };
  assert.equal(L.clipVolumeAt(audio, 0), 0);
  assert.equal(L.clipVolumeAt(audio, 10), 1);
  assert.equal(L.clipVolumeAt(audio, 19), 0);
});

test('a new text or shape layer runs four seconds of the project rate', () => {
  assert.strictEqual(L.DEFAULT_VISUAL_ITEM_SECONDS, 4);
  assert.strictEqual(L.defaultVisualItemFrames(T.fps(30)), 120);
  // Rounded on a fractional rate, and never zero even on an absurd one.
  assert.strictEqual(L.defaultVisualItemFrames({ num: 24000, den: 1001 }), 96);
  assert.strictEqual(L.defaultVisualItemFrames({ num: 1, den: 100 }), 1);
});

test('a visual item is found with the track it rides on', () => {
  const lane = track('t1', 'video', 'V1');
  lane.visualItems = [{ id: 'title-1', start: 0, duration: 120, zIndex: 0, content: { kind: 'text', text: 'Hi' } }];
  const project = projectOf([], [lane]);
  const found = L.findVisualItem(project, 'title-1');
  assert.strictEqual(found.track.id, 't1');
  assert.strictEqual(found.item.id, 'title-1');
  assert.strictEqual(L.findVisualItem(project, 'missing'), null);
});

test('add transition picks the free clip edge nearest the playhead at the default length', () => {
  const clip = (id, start, length) => ({ id, assetId: 'a', start, in: 0, out: length, speed: 1 });
  const project = {
    settings: { width: 1920, height: 1080, rate: { num: 30, den: 1 } },
    tracks: [
      { id: 'v1', kind: 'video', clips: [clip('a', 0, 60), clip('b', 60, 60), clip('c', 120, 10), clip('d', 200, 60)] },
      { id: 'a1', kind: 'audio', clips: [] },
    ],
    transitions: [],
  };
  assert.deepStrictEqual(L.defaultTransitionAt(project, 70, 0.5, null), { op: 'addTransition', fromClipId: 'a', toClipId: 'b', duration: 15 });
  // The cut at 120 is nearer, and a 10-frame clip caps the length.
  assert.deepStrictEqual(L.defaultTransitionAt(project, 110, 1, null), { op: 'addTransition', fromClipId: 'b', toClipId: 'c', duration: 10 });
  project.transitions.push({ fromClipId: 'a', toClipId: 'b' }, { fromClipId: 'b', toClipId: 'c' });
  // Both cuts are taken, and what is left are edges with nothing beside them.
  assert.deepStrictEqual(L.defaultTransitionAt(project, 110, 0.5, null), { op: 'addTransition', fromClipId: 'c', toClipId: '', duration: 10 });
  assert.deepStrictEqual(L.defaultTransitionAt(project, 5, 0.5, null), { op: 'addTransition', fromClipId: '', toClipId: 'a', duration: 15 });
  assert.strictEqual(L.edgeTransition(project, 'b', 'start', 0.5), null);
});

test('a fade covers the edge of its one clip and needs no second picture', () => {
  const lane = track('t1', 'video', 'V1', [clip('c1', 'v', 30, 0, 60)]);
  const project = projectOf([VIDEO], [lane]);
  const fadeIn = { id: 'x1', trackId: 't1', fromClipId: '', toClipId: 'c1', duration: 15 };
  const fadeOut = { id: 'x2', trackId: 't1', fromClipId: 'c1', toClipId: '', duration: 10 };
  project.transitions = [fadeIn, fadeOut];
  assert.deepStrictEqual(L.transitionSpan(project, fadeIn), { start: 30, end: 45, edge: 30 });
  assert.deepStrictEqual(L.transitionSpan(project, fadeOut), { start: 80, end: 90, edge: 90 });
  assert.strictEqual(L.transitionForClip(project, 'c1', 35), fadeIn);
  assert.strictEqual(L.transitionForClip(project, 'c1', 85), fadeOut);
  assert.strictEqual(L.transitionMaxDuration(project, fadeIn), 60);
  assert.strictEqual(L.videoSourceCountAt(project, 35), 1);
});

test('a new subtitle stops at the next one and is refused inside one', () => {
  const track = { kind: 'subtitle', visualItems: [{ start: 100, duration: 30 }, { start: 160, duration: 20 }] };
  assert.deepStrictEqual(L.subtitleSlot(track, 10, 60), { start: 10, duration: 60 });
  assert.deepStrictEqual(L.subtitleSlot(track, 80, 60), { start: 80, duration: 20 });
  assert.deepStrictEqual(L.subtitleSlot(track, 130, 60), { start: 130, duration: 30 });
  assert.strictEqual(L.subtitleSlot(track, 110, 60), null);
  assert.deepStrictEqual(L.subtitleSlot({ visualItems: [] }, 0, 60), { start: 0, duration: 60 });
});

test('gaps come last first, markers step either way, and asset use is counted', () => {
  const track = { clips: [
    { id: 'a', assetId: 'v', start: 0, in: 0, out: 30, speed: 1 },
    { id: 'b', assetId: 'v', start: 50, in: 0, out: 30, speed: 1 },
    { id: 'c', assetId: 'v', start: 80, in: 0, out: 30, speed: 1 },
    { id: 'd', assetId: 'v', start: 120, in: 0, out: 30, speed: 1 },
  ] };
  assert.deepStrictEqual(L.gapsOf(track), [{ start: 110, end: 120 }, { start: 30, end: 50 }]);
  const project = {
    markers: [{ frame: 90 }, { frame: 10 }, { frame: 40 }],
    assets: [{ id: 'v' }, { id: 'p' }, { id: 'unused' }, { id: 'unused-fill' }],
    tracks: [track, { clips: [], visualItems: [
      { content: { kind: 'image', assetId: 'p' } },
      { content: { kind: 'text', style: { fills: [{ kind: 'video', assetId: 'unused-fill' }] } } },
    ] }],
  };
  assert.strictEqual(L.markerFrom(project, 40, 1), 90);
  assert.strictEqual(L.markerFrom(project, 40, -1), 10);
  assert.strictEqual(L.markerFrom(project, 90, 1), null);
  assert.deepStrictEqual([...L.assetUseCounts(project)], [['v', 4], ['p', 1], ['unused', 0], ['unused-fill', 1]]);
});

// --- the ruler builds only the ticks near the view ---------------------------

test('the ruler builds ticks for the view, not for the whole edit', () => {
  const rate = T.fps(30);
  // One hour at full zoom: 0.1 second ticks, 36,000 of them end to end.
  const range = L.visibleTickRange({
    scrollLeft: 100000,
    viewportWidth: 1200,
    totalFrames: 3600 * 30,
    stepFrames: 3,
    rate,
    pxPerSecond: 700,
    margin: 800,
  });
  const count = (range.last - range.first) / 3 + 1;
  assert.ok(count < 500, `built ${count} ticks`);
  assert.equal(range.first % 3, 0);
  assert.ok(L.framesToPx(range.first, rate, 700) <= 100000 - 800);
  assert.ok(L.framesToPx(range.last, rate, 700) >= 100000 + 1200 + 800);
});

test('the tick range stops at the ends of the edit', () => {
  const rate = T.fps(30);
  const start = L.visibleTickRange({ scrollLeft: 0, viewportWidth: 1200, totalFrames: 300, stepFrames: 30, rate, pxPerSecond: 100, margin: 800 });
  assert.deepEqual(start, { first: 0, last: 300 });
  const short = L.visibleTickRange({ scrollLeft: 0, viewportWidth: 1200, totalFrames: 310, stepFrames: 30, rate, pxPerSecond: 100, margin: 800 });
  assert.equal(short.last, 300);
  const empty = L.visibleTickRange({ scrollLeft: 0, viewportWidth: 0, totalFrames: 0, stepFrames: 30, rate, pxPerSecond: 100 });
  assert.deepEqual(empty, { first: 0, last: 0 });
});

// --- a waveform is redrawn only when its picture would change ----------------

test('a waveform key changes with the trim, the width and the colour, and with nothing else', () => {
  const waveform = { peaks: new Array(400), bucketsPerSecond: 40 };
  const clip = { id: 'c1', start: 0, in: 0, out: 300 };
  const key = L.waveformKey(clip, 'a1', waveform, 600, '#205f42');
  assert.equal(L.waveformKey({ ...clip, start: 90, id: 'c9' }, 'a1', waveform, 600, '#205f42'), key);
  assert.notEqual(L.waveformKey({ ...clip, in: 30 }, 'a1', waveform, 600, '#205f42'), key);
  assert.notEqual(L.waveformKey({ ...clip, out: 200 }, 'a1', waveform, 600, '#205f42'), key);
  assert.notEqual(L.waveformKey(clip, 'a1', waveform, 601, '#205f42'), key);
  assert.notEqual(L.waveformKey(clip, 'a1', waveform, 600, '#ffffff'), key);
  assert.notEqual(L.waveformKey(clip, 'a2', waveform, 600, '#205f42'), key);
});

test('a layer that lies over something is drawn a row above it', () => {
  const clip = { id: 'c', start: 0, in: 0, out: 60, speed: 1 };
  const layer = (id, start, zIndex = 0) => ({ id, start, duration: 30, zIndex });
  const rows = (track) => Object.fromEntries(L.layerRows({ kind: 'video', clips: [clip], ...track }));
  assert.deepStrictEqual(rows({ visualItems: [layer('a', 10), layer('b', 20), layer('c', 60)] }), { a: 1, b: 2, c: 0 });
  assert.deepStrictEqual(rows({ clips: [], visualItems: [layer('a', 0, 5), layer('b', 0, 1)] }), { b: 0, a: 1 });
  assert.strictEqual(L.rangeIsFree({ clips: [clip], visualItems: [] }, 60, 90), true);
  assert.strictEqual(L.rangeIsFree({ clips: [clip], visualItems: [] }, 59, 90), false);
});

test('a quiet waveform is drawn tall enough to see and a loud one taller', () => {
  assert.strictEqual(L.waveformHeight(0), 0);
  assert.strictEqual(L.waveformHeight(0.25), 0.5);
  assert.strictEqual(L.waveformHeight(-0.25), -0.5);
  assert.ok(L.waveformHeight(0.5) > L.waveformHeight(0.25));
  assert.strictEqual(L.waveformHeight(1.2), 1);
});
