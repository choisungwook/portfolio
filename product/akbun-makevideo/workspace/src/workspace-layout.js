'use strict';

// The sizes of the panes and the height of the tracks. They belong to this
// window, not to a project, so they live in browser storage beside the panel
// toggles. The sizes themselves are CSS variables; style.css caps them so that
// a smaller window never pushes a pane off screen.
(function (root, factory) {
  const exported = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.workspaceLayoutLib = exported;
})(globalThis, function () {
  const KEY = 'makevideo.layout';
  const TRACKS = { min: 0.6, max: 3, video: 62, audio: 56 };

  // `sign` is which way the pane grows when the handle moves right or down.
  // A share is a part of the parent's width, so both monitors follow the window.
  const SPLITS = {
    'split-pool': { variable: '--pool-width', axis: 'x', sign: 1, panes: ['assets-panel', 'deliver-settings'], min: 240, max: 0.4 },
    'split-side': { variable: '--side-width', axis: 'x', sign: -1, panes: ['selected-panel', 'deliver-queue'], min: 240, max: 0.3 },
    'split-monitors': { variable: '--source-share', axis: 'x', sign: 1, panes: ['source-panel'], share: true, min: 0.2, max: 0.8 },
    'split-lower': { variable: '--lower-height', axis: 'y', sign: -1, panes: ['lower'], min: 160, max: 0.7 },
  };

  /** The value a pane takes when its handle has moved `delta` pixels. `room`
   *  is the length of the parent along the same axis. */
  function sizeAfter(split, start, delta, room) {
    const size = start + split.sign * delta;
    if (split.share) return Math.round(Math.max(split.min, Math.min(split.max, size / room)) * 1000) / 1000;
    return Math.round(Math.max(split.min, Math.min(room * split.max, size)));
  }

  function trackScale(value) {
    const scale = Number(value);
    if (!Number.isFinite(scale) || scale <= 0) return 1;
    return Math.max(TRACKS.min, Math.min(TRACKS.max, scale));
  }

  function createWorkspaceLayout({ document, storage, slider, onChange }) {
    const style = document.documentElement.style;
    let saved = {};
    try {
      saved = JSON.parse(storage.getItem(KEY) || '{}') || {};
    } catch {
      saved = {};
    }

    function store() {
      try {
        storage.setItem(KEY, JSON.stringify(saved));
      } catch {
        // Storage can be unavailable; the sizes still hold for this window.
      }
    }

    function apply(id, value) {
      const split = SPLITS[id];
      if (value === undefined) {
        delete saved[id];
        style.removeProperty(split.variable);
      } else {
        saved[id] = value;
        style.setProperty(split.variable, split.share ? String(value) : `${value}px`);
      }
    }

    function setTrackScale(value) {
      const scale = trackScale(value);
      saved.tracks = scale;
      slider.value = String(scale);
      style.setProperty('--lane-video', `${Math.round(TRACKS.video * scale)}px`);
      style.setProperty('--lane-audio', `${Math.round(TRACKS.audio * scale)}px`);
      store();
      onChange();
    }

    function measure(id) {
      const split = SPLITS[id];
      const handle = document.getElementById(id);
      const side = split.axis === 'x' ? 'width' : 'height';
      // Edit and Deliver put a different pane in the same column.
      const pane = split.panes.map((name) => document.getElementById(name)).find((node) => node.getBoundingClientRect()[side] > 0);
      if (!pane) return null;
      return { start: pane.getBoundingClientRect()[side], room: handle.parentElement.getBoundingClientRect()[side] };
    }

    function wireSplit(id) {
      const split = SPLITS[id];
      const handle = document.getElementById(id);
      const at = (event) => (split.axis === 'x' ? event.clientX : event.clientY);
      let drag = null;
      handle.addEventListener('pointerdown', (event) => {
        const size = event.button === 0 && measure(id);
        if (!size) return;
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        drag = { ...size, from: at(event) };
      });
      handle.addEventListener('pointermove', (event) => {
        if (!drag) return;
        apply(id, sizeAfter(split, drag.start, at(event) - drag.from, drag.room));
        onChange();
      });
      handle.addEventListener('lostpointercapture', () => {
        if (drag) store();
        drag = null;
      });
      handle.addEventListener('dblclick', () => {
        apply(id, undefined);
        store();
        onChange();
      });
      handle.addEventListener('keydown', (event) => {
        const step = { ArrowLeft: -16, ArrowUp: -16, ArrowRight: 16, ArrowDown: 16 }[event.key];
        const size = step && measure(id);
        if (!size) return;
        // The arrows would otherwise move the playhead as well.
        event.preventDefault();
        event.stopPropagation();
        apply(id, sizeAfter(split, size.start, step, size.room));
        store();
        onChange();
      });
    }

    function wire() {
      for (const id of Object.keys(SPLITS)) {
        wireSplit(id);
        if (Number.isFinite(saved[id])) apply(id, saved[id]);
      }
      slider.addEventListener('input', () => setTrackScale(slider.value));
      setTrackScale(saved.tracks);
    }

    function reset() {
      for (const id of Object.keys(SPLITS)) apply(id, undefined);
      setTrackScale(1);
    }

    return { wire, reset, setTrackScale, trackScale: () => trackScale(saved.tracks) };
  }

  return { createWorkspaceLayout, sizeAfter, trackScale, SPLITS };
});
