'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createProgramMonitorUi, visualTransformFor } = require('../src/program-monitor-ui.js');

test('a drag preview leaves the project transform untouched', () => {
  const item = {
    id: 'shape-1',
    transform: { x: 10, y: 20, width: 100, height: 60, rotation: 0, opacity: 1 },
  };
  const next = { ...item.transform, x: 40, y: 50 };

  assert.strictEqual(visualTransformFor(item, { itemId: item.id, next }), next);
  assert.deepStrictEqual(item.transform, {
    x: 10,
    y: 20,
    width: 100,
    height: 60,
    rotation: 0,
    opacity: 1,
  });
  assert.strictEqual(visualTransformFor(item, null), item.transform);
});

test('loading a document resets program monitor editing state through its controller', () => {
  const calls = [];
  const controller = createProgramMonitorUi({
    dom: {
      stage: {
        style: { transform: 'scale(2)' },
        classList: {
          remove: (name) => calls.push(['remove', name]),
        },
      },
    },
    getPreview: () => ({
      setEditing: (active) => calls.push(['setEditing', active]),
    }),
  });

  controller.resetDocumentUi();

  assert.deepStrictEqual(calls, [
    ['remove', 'editing'],
    ['setEditing', false],
  ]);
});

test('a subtitle background box is as wide as each line, not the whole track', () => {
  globalThis.window = { devicePixelRatio: 1 };
  const boxes = [];
  const context = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'measureText') {
        return (text) => ({ actualBoundingBoxLeft: text.length * 10, actualBoundingBoxRight: text.length * 10, fontBoundingBoxAscent: 50, fontBoundingBoxDescent: 14 });
      }
      if (key === 'roundRect') return (...box) => boxes.push({ box, fill: target.fillStyle });
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  const project = {
    settings: { width: 1920, height: 1080 },
    tracks: [{
      kind: 'subtitle',
      subtitleStyle: { fontSize: 64, background: { color: '#0e1116d9', paddingX: 28, paddingY: 10, radius: 8 } },
      visualItems: [{ id: 's1', start: 0, duration: 30, zIndex: 0, content: { kind: 'text', text: 'Short line' } }],
    }],
  };
  const controller = createProgramMonitorUi({
    dom: {
      stageVisuals: { width: 0, height: 0, getContext: () => context },
      stage: { getBoundingClientRect: () => ({ width: 1920, height: 1080 }) },
    },
    state: { project },
    getPreview: () => ({ mode: () => 'timeline', usesNativeMonitor: () => false, isExact: () => false, position: () => 0 }),
  });

  controller.drawStageVisuals();

  assert.strictEqual(boxes.length, 1);
  const [left, , width] = boxes[0].box;
  assert.strictEqual(width, 10 * 20 + 2 * 28, 'text width plus the padding on both sides');
  assert.strictEqual(left, (1920 - 192) / 2 - 100 - 28, 'centred on the caption');
  assert.strictEqual(boxes[0].fill, '#0e1116d9');
});

test('the page applies the monitor zoom only while it draws the picture itself', () => {
  const stage = { style: { transform: '' }, classList: { toggle() {} } };
  const state = {
    settings: {}, selectedVisualItemId: null,
    project: { settings: { width: 1920, height: 1080 }, tracks: [] },
  };
  const controller = createProgramMonitorUi({
    dom: { stage },
    state,
    G: { visible: () => false },
    deferTimelineOverlaySync: () => false,
    api: { available: false },
    getPreview: () => ({
      mode: () => 'timeline', usesNativeMonitor: () => true, isPlaying: () => false,
      setEditing() {}, clearExact() {}, redraw() {},
      zoomState: () => ({ zoom: 2, x: -40, y: -20, available: true }),
    }),
  });

  controller.applyPageZoom();
  assert.strictEqual(stage.style.transform, '', 'the native view zooms by itself');
  state.selectedVisualItemId = 's1';
  controller.syncEditorOverlay();
  assert.strictEqual(stage.style.transform, 'translate(-40px, -20px) scale(2)');
  state.selectedVisualItemId = null;
  controller.syncEditorOverlay();
  assert.strictEqual(stage.style.transform, '');
});
