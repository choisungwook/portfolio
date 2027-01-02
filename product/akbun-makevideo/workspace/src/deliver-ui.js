'use strict';

// The Deliver page: what to render on the left, what is waiting on the right.
// The queue itself belongs to Rust, which keeps a copy of the edit per job.

(function (root, factory) {
  const exported = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
  else root.deliverUiLib = exported;
})(globalThis, function () {
  const LONG_EDGE = { '480p': 854, hd: 1280, fhd: 1920, '4k': 3840 };
  const PRESETS = {
    youtube: { preset: 'fhd', quality: 'high' },
    master: { preset: '4k', quality: 'high' },
    review: { preset: '480p', quality: 'low' },
  };
  const STATES = { queued: 'Waiting', done: 'Finished', failed: 'Failed', cancelled: 'Cancelled' };
  // YouTube shows a square or vertical video as a Short up to this length.
  const SHORT_SECONDS = 180;

  function renderSize({ width, height }, preset) {
    const long = LONG_EDGE[preset] || LONG_EDGE.fhd;
    const even = (value) => Math.max(2, Math.round(value) - (Math.round(value) % 2));
    return width >= height
      ? { width: even(long), height: even((long * height) / width) }
      : { width: even((long * width) / height), height: even(long) };
  }

  /** A file name somebody typed, without what a path would read as a folder. */
  function fileName(text) {
    const name = String(text).replace(/\.mp4$/i, '').replace(/[\\/:]/g, '-').trim();
    return `${name || 'render'}.mp4`;
  }

  function createDeliverUi(deps) {
    const {
      api, state, el, L, T, rate, projectDir, projectName, baseName, reportError,
      getPreview, persistSettings, openYoutube,
    } = deps;
    let jobs = [];
    let sections = [];
    let custom = null;
    let folder = '';
    let offeredFor = '';

    const total = () => L.projectDurationFrames(state.project);
    const clock = (frames) => L.formatTimecode(frames, rate());

    function range() {
      const choice = el('rs-range').value;
      if (choice === 'custom') return custom;
      return choice ? sections[Number(choice)] : null;
    }

    function fill() {
      // A name is offered once per project and timeline; after that it is theirs.
      const offer = `${state.path || ''}\n${state.project.timelineName || ''}`;
      if (offer !== offeredFor) {
        offeredFor = offer;
        const several = Object.keys(state.project.timelines || {}).length > 0;
        el('rs-name').value = several ? `${projectName()} - ${state.project.timelineName}` : projectName();
        folder = projectDir() || state.boot?.workspace || '';
        custom = null;
        el('rs-range').value = '';
      }
      el('rs-folder').value = folder;
      el('rs-folder').title = folder;
      const chosen = el('rs-range').value;
      sections = L.markerSections(state.project);
      const ranges = el('rs-range');
      ranges.options.length = 2;
      for (const [index, { start, end, name }] of sections.entries()) {
        ranges.add(new Option(`${clock(start)} – ${clock(end)}${name ? ` · ${name}` : ''}`, String(index)));
      }
      ranges.value = chosen;
      if (ranges.value !== chosen) ranges.value = '';
      el('rs-rate').textContent = `${T.rateLabel(rate())} fps, as the timeline`;
      el('rs-preset').value = LONG_EDGE[state.settings.renderPreset] ? state.settings.renderPreset : 'fhd';
      el('rs-quality').value = ['high', 'medium', 'low'].includes(state.settings.renderQuality)
        ? state.settings.renderQuality : 'medium';
      summarize();
    }

    function summarize() {
      const settings = state.project.settings;
      const { width, height } = renderSize(settings, el('rs-preset').value);
      if (el('rs-range').value === 'custom' && !custom) custom = { start: 0, end: Math.max(1, total()) };
      const part = range();
      const frames = part ? part.end - part.start : total();
      el('rs-custom').hidden = el('rs-range').value !== 'custom';
      el('rs-custom-range').textContent = custom ? `${clock(custom.start)} – ${clock(custom.end)}` : '';
      const short = height < width ? '' : frames / T.rateToNumber(rate()) <= SHORT_SECONDS
        ? ' · fits YouTube Shorts' : ' · over 3 minutes, so not a YouTube Short';
      el('rs-summary').textContent = `${width} × ${height} · ${clock(frames)} long${short}`;
      el('rs-upscale').hidden = width <= settings.width && height <= settings.height;
      const problem = !state.boot?.ffmpeg
        ? 'Rendering needs ffmpeg. Install it with `brew install ffmpeg`, or choose its folder in App settings.'
        : total() <= 0 ? 'The timeline is empty.' : '';
      showProblem(problem);
      el('rs-add').disabled = Boolean(problem);
      el('deliver-timeline').disabled = total() <= 0;
      // The SRT is written from the first subtitle track.
      el('deliver-srt').disabled = !L.tracksOf(state.project, 'subtitle')[0]?.visualItems?.length;
    }

    function showProblem(text) {
      el('rs-problem').textContent = text;
      el('rs-problem').hidden = !text;
    }

    function mark(which) {
      const at = Math.max(0, Math.min(Math.round(getPreview().position()), Math.max(0, total() - 1)));
      const now = custom || { start: 0, end: total() };
      custom = which === 'in'
        ? { start: at, end: now.end > at ? now.end : total() }
        : { start: now.start <= at ? now.start : 0, end: at + 1 };
      summarize();
    }

    async function add() {
      const part = range();
      const preset = el('rs-preset').value;
      const quality = el('rs-quality').value;
      el('rs-add').disabled = true;
      try {
        await api.queueRender({
          path: `${folder}/${fileName(el('rs-name').value)}`,
          preset,
          quality,
          range: part && { start: part.start, end: part.end },
        }, state.doc.revision);
        showProblem('');
      } catch (error) {
        showProblem(String(error));
      } finally {
        el('rs-add').disabled = false;
      }
    }

    function jobElement(job) {
      const item = document.createElement('li');
      item.className = `queue-job ${job.state}`;
      const head = document.createElement('div');
      head.className = 'queue-head';
      const title = document.createElement('strong');
      title.textContent = baseName(job.path);
      title.title = job.path;
      head.appendChild(title);
      if (job.state !== 'rendering') {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'asset-remove';
        remove.dataset.jobRemove = job.id;
        remove.setAttribute('aria-label', `Remove ${baseName(job.path)} from the queue`);
        remove.textContent = '×';
        head.appendChild(remove);
      }
      const detail = document.createElement('p');
      detail.className = 'dim small-text';
      detail.textContent = [
        job.timeline,
        { '480p': '480p', hd: '720p', fhd: '1080p', '4k': '4K' }[job.preset],
        job.range ? 'part of the timeline' : '',
      ].filter(Boolean).join(' · ');
      const status = document.createElement('p');
      status.className = 'small-text queue-state';
      status.textContent = job.state === 'rendering' ? `Rendering ${job.percent}%` : STATES[job.state];
      item.append(head, detail, status);
      if (job.state === 'rendering') {
        const bar = document.createElement('progress');
        bar.max = 100;
        bar.value = job.percent;
        item.appendChild(bar);
      }
      const note = job.state === 'failed' ? job.message
        : job.missingFonts?.length ? `Not installed, drawn in another font: ${job.missingFonts.join(', ')}` : '';
      if (note) {
        const line = document.createElement('p');
        line.className = 'small-text danger-text';
        line.textContent = note;
        item.appendChild(line);
      }
      // A part rendered to check it is not the video.
      if (job.state === 'done' && !job.range) {
        const upload = document.createElement('button');
        upload.type = 'button';
        upload.className = 'small';
        upload.dataset.jobUpload = job.path;
        upload.textContent = 'Upload to YouTube…';
        item.appendChild(upload);
      }
      return item;
    }

    function renderQueue() {
      const waiting = jobs.filter((job) => job.state === 'queued').length;
      state.rendering = jobs.some((job) => job.state === 'rendering');
      el('queue-list').replaceChildren(...jobs.map(jobElement));
      el('queue-empty').hidden = jobs.length > 0;
      el('queue-start').disabled = state.rendering || !waiting;
      el('queue-start').textContent = waiting > 1 ? `Render ${waiting} jobs` : 'Render';
      el('queue-cancel').hidden = !state.rendering;
    }

    function onQueue(next) {
      jobs = next || [];
      renderQueue();
    }

    function onProgress({ positionMs, totalMs }) {
      const job = jobs.find((entry) => entry.state === 'rendering');
      if (!job) return;
      const percent = totalMs > 0 ? Math.min(100, Math.floor((positionMs / totalMs) * 100)) : 0;
      if (percent === job.percent) return;
      job.percent = percent;
      renderQueue();
    }

    function onDone(result) {
      // The newest whole video is the one an upload offers.
      if (result.ok && !result.partial) state.lastRender = result.path;
      if (!result.ok && !result.cancelled) reportError(result.message || 'Render failed', 'render');
    }

    function wire() {
      for (const button of document.querySelectorAll('[data-deliver-preset]')) {
        button.addEventListener('click', () => {
          const { preset, quality } = PRESETS[button.dataset.deliverPreset];
          el('rs-preset').value = preset;
          el('rs-quality').value = quality;
          remember();
        });
      }
      for (const id of ['rs-preset', 'rs-quality']) el(id).addEventListener('change', remember);
      el('rs-range').addEventListener('change', summarize);
      el('rs-in').addEventListener('click', () => mark('in'));
      el('rs-out').addEventListener('click', () => mark('out'));
      el('rs-browse').addEventListener('click', async () => {
        const picked = await api.pickFolder('Render folder');
        if (!picked) return;
        folder = picked;
        fill();
      });
      el('rs-add').addEventListener('click', add);
      el('queue-start').addEventListener('click', () => {
        getPreview().pause();
        api.queueStart().catch((error) => showProblem(String(error)));
      });
      el('queue-cancel').addEventListener('click', () => api.cancelRender());
      el('queue-list').addEventListener('click', (event) => {
        const remove = event.target.closest('[data-job-remove]');
        if (remove) api.queueRemove(Number(remove.dataset.jobRemove)).catch((error) => showProblem(String(error)));
        const upload = event.target.closest('[data-job-upload]');
        if (upload) openYoutube(upload.dataset.jobUpload);
      });
    }

    function remember() {
      state.settings.renderPreset = el('rs-preset').value;
      state.settings.renderQuality = el('rs-quality').value;
      persistSettings();
      summarize();
    }

    return { fill, summarize, mark, add, wire, onQueue, onProgress, onDone };
  }

  return { createDeliverUi, renderSize, fileName };
});
