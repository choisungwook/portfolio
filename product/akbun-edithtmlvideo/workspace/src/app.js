(function () {
  const lib = globalThis.editHtmlVideoLib;
  const backend = globalThis.editHtmlVideoBackend;
  const T = globalThis.__TAURI__;
  const $ = (id) => document.getElementById(id);
  const ui = {
    open: $('open-folder'), reload: $('reload'), folder: $('folder'), fps: $('fps'), export: $('export'),
    updates: $('check-updates'), box: $('frame-box'), scene: $('scene'), overlay: $('overlay'), empty: $('empty'),
    form: $('comment-form'), where: $('comment-where'), body: $('comment-body'), cancelComment: $('comment-cancel'),
    list: $('comment-list'), count: $('comment-count'), play: $('play'), seek: $('seek'), time: $('time'),
    status: $('status'), progress: $('progress'), cancelExport: $('cancel-export'),
  };

  const state = {
    project: null, // { dir, entry, entryName, name, comments, sceneUrl }
    meta: null, // { duration, captions, width, height, animated } from the bridge
    t: 0, playing: false, playFrom: 0, playStart: 0,
    comments: [], selected: null, draft: null, exporting: false, cancelled: false,
  };

  // ---- scene messaging ---------------------------------------------------
  let nextId = 1;
  const waiting = new Map();
  let inFlight = false;
  let wanted = null; // a time asked for while a seek was in flight

  window.addEventListener('message', (event) => {
    if (event.source !== ui.scene.contentWindow) return;
    const msg = event.data || {};
    if (msg.type === 'ready') onSceneReady(msg);
    if (msg.type === 'frame' && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? reject(new Error(msg.error)) : resolve(msg.data);
    }
  });

  function seekScene(t, capture) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      ui.scene.contentWindow.postMessage({ type: 'seek', id, t, capture }, '*');
    });
  }

  function duration() {
    return state.meta ? state.meta.duration ?? lib.STILL_SECONDS : 0;
  }

  // ---- project -----------------------------------------------------------
  async function openProject(dir) {
    try {
      const p = await backend.open(dir);
      state.project = p;
      state.comments = lib.readComments(p.comments);
      state.selected = null;
      state.draft = null;
      state.meta = null;
      ui.folder.textContent = p.dir;
      ui.folder.title = p.dir;
      ui.empty.hidden = true;
      setStatus('Loading scene…');
      ui.scene.src = p.sceneUrl;
      if (dir) localStorage.setItem('lastDir', dir);
      renderComments();
    } catch (err) {
      setStatus(String(err.message || err));
      if (state.autoExport) backend.finishLaunch(false, ui.status.textContent);
    }
  }

  function onSceneReady(meta) {
    state.meta = meta;
    ui.scene.style.width = meta.width + 'px';
    ui.scene.style.height = meta.height + 'px';
    ui.box.classList.toggle('on', meta.width > 0);
    fit();
    const ok = meta.width > 0;
    for (const el of [ui.export, ui.reload, ui.play, ui.seek]) el.disabled = !ok;
    ui.reload.disabled = false;
    ui.seek.max = String(duration());
    const kind = meta.animated ? `${duration()}s animated` : `still, exported as ${duration()}s`;
    setStatus(ok ? `${meta.width}×${meta.height}, ${kind}, ${meta.captions.length} captions` : 'No <canvas> found in the scene.');
    goto(Math.min(state.t, duration()));
    if (state.autoExport) {
      state.autoExport = false;
      if (!ok) return backend.finishLaunch(false, ui.status.textContent);
      if (state.snapshotAt != null) {
        snapshot(state.snapshotAt).then(
          (out) => backend.finishLaunch(true, out),
          (err) => backend.finishLaunch(false, String(err.message || err)));
      } else {
        exportVideo().then((result) => backend.finishLaunch(!!result, result ? result.video : ui.status.textContent));
      }
    }
  }

  function fit() {
    if (!state.meta || !state.meta.width) return;
    const stage = $('stage');
    const scale = Math.min((stage.clientWidth - 24) / state.meta.width, (stage.clientHeight - 24) / state.meta.height);
    state.scale = scale;
    ui.scene.style.transform = `scale(${scale})`;
    ui.box.style.width = state.meta.width * scale + 'px';
    ui.box.style.height = state.meta.height * scale + 'px';
    drawBoxes();
  }
  window.addEventListener('resize', fit);

  // ---- playback ----------------------------------------------------------
  function goto(t) {
    state.t = Math.max(0, Math.min(t, duration()));
    ui.seek.value = String(state.t);
    ui.time.textContent = `${lib.clock(state.t)} / ${lib.clock(duration())}`;
    drawBoxes();
    if (!state.meta || !state.meta.animated) return;
    if (inFlight) {
      wanted = state.t; // drawn once the current seek answers, so the last request always lands
      return;
    }
    inFlight = true;
    seekScene(state.t, false).catch((err) => setStatus(String(err.message || err))).finally(() => {
      inFlight = false;
      if (wanted !== null) {
        wanted = null;
        goto(state.t);
      }
    });
  }

  function setPlaying(on) {
    state.playing = on && !state.exporting;
    ui.play.textContent = state.playing ? '❚❚' : '▶';
    ui.play.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
    if (state.playing) {
      if (state.t >= duration()) state.t = 0;
      state.playFrom = state.t;
      state.playStart = performance.now();
      cancelDraft();
      requestAnimationFrame(tick);
    }
  }

  function tick(now) {
    if (!state.playing) return;
    const t = state.playFrom + (now - state.playStart) / 1000;
    if (t >= duration()) {
      goto(duration());
      setPlaying(false);
      return;
    }
    goto(t); // drops a frame when the previous seek has not answered yet
    requestAnimationFrame(tick);
  }

  ui.play.addEventListener('click', () => setPlaying(!state.playing));
  ui.seek.addEventListener('input', () => { setPlaying(false); goto(Number(ui.seek.value)); });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('textarea, input, select')) return;
    if (e.code === 'Space' && !ui.play.disabled) { e.preventDefault(); setPlaying(!state.playing); }
  });

  // ---- comments ----------------------------------------------------------
  function visibleComments() {
    return state.comments.filter((c) => c.id === state.selected || Math.abs(c.t - state.t) < 0.5);
  }

  function drawBoxes() {
    ui.overlay.replaceChildren();
    const s = state.scale || 1;
    const add = (rect, cls) => {
      const el = document.createElement('div');
      el.className = 'box ' + cls;
      Object.assign(el.style, { left: rect.x * s + 'px', top: rect.y * s + 'px', width: rect.w * s + 'px', height: rect.h * s + 'px' });
      ui.overlay.append(el);
    };
    for (const c of visibleComments()) if (c.rect) add(c.rect, c.id === state.selected ? 'selected' : '');
    if (state.draft) add(state.draft.rect, 'draft');
  }

  let dragFrom = null;
  ui.overlay.addEventListener('pointerdown', (e) => {
    if (!state.meta || state.exporting) return;
    setPlaying(false);
    const r = ui.overlay.getBoundingClientRect();
    dragFrom = { x: e.clientX - r.left, y: e.clientY - r.top };
    ui.overlay.setPointerCapture(e.pointerId);
  });
  ui.overlay.addEventListener('pointermove', (e) => {
    if (!dragFrom) return;
    const r = ui.overlay.getBoundingClientRect();
    const rect = lib.normalizeRect(dragFrom, { x: e.clientX - r.left, y: e.clientY - r.top }, state.scale, state.meta.width, state.meta.height);
    state.draft = { t: state.t, rect };
    drawBoxes();
  });
  ui.overlay.addEventListener('pointerup', () => {
    if (!dragFrom) return;
    dragFrom = null;
    if (!state.draft || state.draft.rect.w < 4 || state.draft.rect.h < 4) {
      // A click without a drag comments on the whole frame.
      state.draft = { t: state.t, rect: null };
    }
    const r = state.draft.rect;
    ui.where.textContent = `At ${lib.clock(state.draft.t)}` + (r ? `, area ${r.x},${r.y} ${r.w}×${r.h}` : ', whole frame');
    ui.form.hidden = false;
    ui.body.focus();
    drawBoxes();
  });

  function cancelDraft() {
    state.draft = null;
    ui.form.hidden = true;
    ui.body.value = '';
    drawBoxes();
  }
  ui.cancelComment.addEventListener('click', cancelDraft);

  ui.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.draft || !ui.body.value.trim()) return;
    state.comments = lib.addComment(state.comments, { t: state.draft.t, rect: state.draft.rect, body: ui.body.value });
    cancelDraft();
    await saveComments();
  });
  ui.body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ui.form.requestSubmit();
    if (e.key === 'Escape') cancelDraft();
  });

  async function saveComments() {
    renderComments();
    try {
      const size = state.meta ? { width: state.meta.width, height: state.meta.height } : null;
      await backend.saveComments(state.project.dir, lib.commentsFile(state.comments, size));
      setStatus(`Saved ${state.comments.length} comments to comments.json`);
    } catch (err) {
      setStatus('Could not save comments: ' + (err.message || err));
    }
  }

  function renderComments() {
    ui.count.textContent = state.comments.length ? `(${state.comments.length})` : '';
    ui.list.replaceChildren(...state.comments.map((c) => {
      const li = document.createElement('li');
      li.className = c.id === state.selected ? 'selected' : '';
      const meta = document.createElement('div');
      meta.className = 'meta';
      const at = document.createElement('span');
      at.className = 'mono';
      at.textContent = lib.clock(c.t) + (c.rect ? '' : ' · frame');
      const del = document.createElement('button');
      del.className = 'delete';
      del.textContent = '✕';
      del.title = 'Delete';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        state.comments = lib.removeComment(state.comments, c.id);
        saveComments();
      });
      meta.append(at, del);
      const body = document.createElement('div');
      body.className = 'body';
      body.textContent = c.body;
      li.append(meta, body);
      li.addEventListener('click', () => {
        setPlaying(false);
        state.selected = c.id;
        renderComments();
        goto(c.t);
      });
      return li;
    }));
  }

  // ---- export ------------------------------------------------------------
  async function exportVideo() {
    const { width, height, animated, captions } = state.meta;
    const fps = Number(ui.fps.value);
    const frames = lib.frameCount(duration(), fps);
    setPlaying(false);
    setExporting(true);
    let paths;
    try {
      paths = await backend.startExport(state.project.dir, { fps, width, height });
      // A still scene is the same picture every frame, so capture it once.
      const still = animated ? null : await seekScene(0, true);
      for (let i = 0; i < frames; i++) {
        if (state.cancelled) break;
        const buf = still || await seekScene(i / fps, true);
        if (!buf) throw new Error('The scene has no canvas to capture.');
        await backend.sendFrame(buf);
        ui.progress.value = (i + 1) / frames;
        if (i % fps === 0) setStatus(`Rendering frame ${i + 1} / ${frames}`);
      }
      if (state.cancelled) {
        await backend.cancelExport();
        setStatus('Export cancelled.');
        return;
      }
      setStatus('Finishing mp4…');
      const result = await backend.finishExport({
        srt: captions.length ? lib.toSrt(captions) : null,
        fcpxml: lib.toFcpxml({ name: state.project.name, fps, frames, width, height, mediaPath: paths.video }),
      });
      showResult(result);
      return result;
    } catch (err) {
      if (paths) await backend.cancelExport().catch(() => {});
      setStatus('Export failed: ' + (err.message || err));
    } finally {
      setExporting(false);
      goto(state.t);
    }
  }

  // One frame as png, for a --frame run.
  async function snapshot(t) {
    const { width, height } = state.meta;
    const buf = await seekScene(Math.min(Math.max(t, 0), duration()), true);
    if (!buf) throw new Error('The scene has no canvas to capture.');
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf), width, height), 0, 0);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
    return backend.saveSnapshot(await blob.arrayBuffer());
  }

  function showResult(result) {
    ui.status.replaceChildren('Exported ');
    for (const path of [result.video, result.srt, result.fcpxml].filter(Boolean)) {
      const a = document.createElement('a');
      a.href = '#';
      a.textContent = path.split(/[\\/]/).pop();
      a.title = path;
      a.addEventListener('click', (e) => { e.preventDefault(); backend.reveal(path); });
      ui.status.append(a, ' ');
    }
    ui.status.title = result.video;
  }

  function setExporting(on) {
    state.exporting = on;
    state.cancelled = false;
    ui.progress.hidden = !on;
    ui.progress.value = 0;
    ui.cancelExport.hidden = !on;
    for (const el of [ui.export, ui.reload, ui.open, ui.play, ui.seek, ui.fps]) el.disabled = on;
  }

  ui.export.addEventListener('click', exportVideo);
  ui.cancelExport.addEventListener('click', () => { state.cancelled = true; });

  function setStatus(text) {
    ui.status.textContent = text;
    ui.status.title = text;
  }

  // ---- start -------------------------------------------------------------
  ui.reload.addEventListener('click', () => openProject(state.project && state.project.dir));

  if (backend.kind === 'desktop') {
    ui.open.hidden = false;
    ui.updates.hidden = false;
    ui.open.addEventListener('click', async () => {
      const dir = await backend.pickFolder();
      if (dir) openProject(dir);
    });
    ui.updates.addEventListener('click', async () => {
      try {
        const update = await T.updater.check();
        if (!update) return T.dialog.message('You are on the latest version.');
        if (!(await T.dialog.ask(`Version ${update.version} is available. Install and restart?`))) return;
        setStatus('Downloading update…');
        await update.downloadAndInstall();
        await T.process.relaunch();
      } catch (err) {
        setStatus('Update failed: ' + (err.message || err));
      }
    });
    backend.launchArgs().then((args) => {
      state.autoExport = (args.export || args.frame != null) && !!args.dir;
      state.snapshotAt = args.frame;
      if (args.fps) ui.fps.value = String(args.fps);
      const start = args.dir || localStorage.getItem('lastDir');
      if (start) openProject(start);
      if (state.autoExport) {
        setTimeout(() => { if (!state.meta) backend.finishLaunch(false, 'The scene did not report ready within 60 s.'); }, 60000);
      } else if (args.export || args.frame != null) backend.finishLaunch(false, 'usage: akbun-edithtmlvideo [--export | --frame <t> --out <png>] <folder>');
    });
  } else {
    openProject();
  }
})();
