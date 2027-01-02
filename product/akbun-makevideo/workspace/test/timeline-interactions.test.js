'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createTimelineInteractions,
  horizontalWheelDelta,
  trackHeightScale,
} = require('../src/timeline-interactions.js');

test('option wheel scrolls the timeline sideways and shift wheel sizes the tracks', () => {
  assert.equal(horizontalWheelDelta({ altKey: true, deltaY: 72, deltaX: 0 }), 72);
  assert.equal(horizontalWheelDelta({ altKey: true, deltaY: 0, deltaX: -18 }), -18);
  assert.equal(horizontalWheelDelta({ altKey: false, deltaY: 72, deltaX: 0 }), 0);
  assert.equal(horizontalWheelDelta({ shiftKey: true, deltaY: 72, deltaX: 0 }), 0);
  assert.ok(trackHeightScale(1, { shiftKey: true, deltaY: -100 }) > 1, 'wheel up makes tracks taller');
  assert.ok(trackHeightScale(1, { shiftKey: true, deltaY: 100 }) < 1);
  assert.equal(trackHeightScale(3, { shiftKey: true, deltaY: -1000 }), 3);
  assert.equal(trackHeightScale(0.6, { shiftKey: true, deltaX: 1000 }), 0.6);
  assert.equal(trackHeightScale(1.2, { shiftKey: false, deltaY: 100 }), 1.2);
});

class FakeClassList {
  constructor() {
    this.values = new Set();
  }

  add(value) {
    this.values.add(value);
  }

  remove(value) {
    this.values.delete(value);
  }

  toggle(value, active) {
    if (active) this.values.add(value);
    else this.values.delete(value);
  }

  contains(value) {
    return this.values.has(value);
  }
}

test('a Source Monitor drag inserts its selected range at the dropped frame', async (context) => {
  const originalDocument = global.document;
  context.after(() => {
    global.document = originalDocument;
  });

  const track = { id: 'v2', kind: 'video' };
  const lane = { dataset: { trackId: track.id }, classList: new FakeClassList() };
  const ghost = { style: {}, remove() {} };
  global.document = {
    body: { appendChild() {}, classList: new FakeClassList() },
    createElement: () => ghost,
    elementFromPoint: () => ({ closest: (selector) => selector === '.lane' ? lane : null }),
  };

  const source = {
    asset: { id: 'asset-1', name: 'take.mp4', kind: 'video', hasAudio: true },
    selection: { inPoint: 30, outPoint: 120 },
    video: true,
    audio: false,
    rippleAllTracks: false,
  };
  const inserted = [];
  const interactions = createTimelineInteractions({
    HANDLE_PX: 8,
    L: {
      canAccept: () => true,
      findTrack: () => track,
      snapTime: (_project, frame) => frame,
    },
    api: {},
    baseName: (path) => path,
    dom: {
      lanes: { querySelectorAll: () => [lane] },
      sourcePanel: { classList: new FakeClassList() },
    },
    edit: async () => {},
    frameAtClientX: () => 75,
    getPreview: () => ({ position: () => 0 }),
    getSourceDrag: () => source,
    hydrateDuration() {},
    insertSourceAt: async (...args) => inserted.push(args),
    probePaths: async () => [],
    rate: () => ({ num: 30, den: 1 }),
    renderTimeline() {},
    selectAsset() {},
    selectClip() {},
    selectVisualItem() {},
    snapTolerance: () => 0,
    syncEditorOverlay() {},
    addText: async () => {},
    addShape: async () => {},
    state: { project: {} },
  });

  const down = { button: 0, clientX: 10, clientY: 10, preventDefault() {} };
  interactions.beginSourceDrag(down);
  interactions.updateSourceDrag({ clientX: 20, clientY: 20 });
  await interactions.endSourceDrag({ clientX: 120, clientY: 20 });

  assert.deepStrictEqual(inserted, [[source, track.id, 75]]);
  assert.strictEqual(lane.classList.contains('drop-target'), false);
});

test('the first drop makes the tracks each file needs and nothing else', () => {
  const L = require('../src/timeline.js');
  const project = {
    settings: { width: 1920, height: 1080, rate: { num: 30, den: 1 } }, tracks: [],
  };
  const drop = (tracks, trackId, assets) => createTimelineInteractions({
    L,
    rate: () => project.settings.rate,
    state: { project: { ...project, tracks }, settings: { defaultWidth: 1920, defaultHeight: 1080 } },
  }).dropCommands(trackId, assets, 0);
  const take = { id: 'v', kind: 'video', hasAudio: true, durationMs: 1000, width: 1920, height: 1080 };
  const song = { id: 's', kind: 'audio', hasAudio: true, durationMs: 2000 };
  const short = (commands) => commands.map((command) => command.trackKind || `${command.assetId}@${command.start}`);

  assert.deepStrictEqual(short(drop([], '', [song])), ['audio', 's@0']);
  assert.deepStrictEqual(short(drop([], '', [{ ...take, hasAudio: false }])), ['video', 'v@0']);
  assert.deepStrictEqual(short(drop([], '', [take, take])), ['video', 'audio', 'v@0', 'v@0', 'v@30', 'v@30']);

  // A song let go over a video track goes to an audio track of its own.
  const v1 = { id: 'v1', kind: 'video', clips: [] };
  const [made, clip] = drop([v1], 'v1', [song]);
  assert.strictEqual(made.trackKind, 'audio');
  assert.strictEqual(clip.trackId, made.id);

  // Music already lies where the picture's sound would go, so it gets a track.
  const a1 = { id: 'a1', kind: 'audio', clips: [{ start: 0, in: 0, out: 60, speed: 1 }] };
  const beside = drop([v1, a1], 'v1', [take]);
  assert.deepStrictEqual(short(beside), ['audio', 'v@0', 'v@0']);
  assert.strictEqual(beside[2].trackId, beside[0].id);
  // The row under the tracks makes new ones even where there is room.
  assert.deepStrictEqual(short(drop([v1, a1], '', [take])), ['video', 'audio', 'v@0', 'v@0']);
});
