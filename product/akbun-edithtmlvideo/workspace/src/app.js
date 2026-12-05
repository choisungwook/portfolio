(function () {
  const lib = globalThis.editHtmlVideoLib;
  const backend = globalThis.editHtmlVideoBackend;
  const T = globalThis.__TAURI__;
  const $ = (id) => document.getElementById(id);
  const W = 1920, H = 1080;
  const ui = {
    open: $('open-folder'), reload: $('reload'), folder: $('folder'), fps: $('fps'), export: $('export'),
    fullscreen: $('fullscreen'), updates: $('check-updates'), stage: $('stage'), box: $('frame-box'),
    frames: [$('shot-a'), $('shot-b')], overlay: $('overlay'), empty: $('empty'),
    shotPanel: $('shot-panel'), shotName: $('shot-name'), shotLen: $('shot-len'), lines: document.querySelector('#lines tbody'),
    shotWarn: $('shot-warn'), textPanel: $('text-panel'), textWhere: $('text-where'), textValue: $('text-value'),
    textCancel: $('text-cancel'), form: $('comment-form'), where: $('comment-where'), body: $('comment-body'),
    cancelComment: $('comment-cancel'), list: $('comment-list'), count: $('comment-count'),
    moveLeft: $('move-left'), moveRight: $('move-right'), duplicate: $('duplicate'), del: $('delete'), zoom: $('zoom'),
    tracks: $('tracks'), lanes: $('lanes'), laneShots: $('lane-shots'), laneLines: $('lane-lines'),
    laneComments: $('lane-comments'), playhead: $('playhead'), play: $('play'), time: $('time'),
    status: $('status'), progress: $('progress'), cancelExport: $('cancel-export'),
  };

  const state = {
    project: null, // { dir, name }
    files: new Map(), // shot name -> HTML text, the truth
    order: [], // shot names in play order
    tl: lib.timeline([]), // { items: [{ name, len, cue, say, start }], total }
    cur: -1, t: 0, playing: false, playFrom: 0, playStart: 0,
    fresh: true, // the current shot has not been played since it was shown
    tool: 'comment', comments: [], selected: null, draft: null, pick: null,
    exporting: false, cancelled: false, scale: 1,
  };
  const shot = () => state.tl.items[state.cur];

  // ---- shot frames -------------------------------------------------------
  // Two iframes: the one on screen and the next shot loading behind it, so
  // moving to the next shot shows a picture that is already drawn.
  let nextId = 1;
  const waiting = new Map();
  const frameOf = (source) => ui.frames.find((f) => f.contentWindow === source);

  window.addEventListener('message', (event) => {
    const f = frameOf(event.source);
    if (!f) return;
    const msg = event.data || {};
    if (msg.type === 'ready' && f._ready) {
      f._ready(msg);
      f._ready = null;
    }
    if ((msg.type === 'frame' || msg.type === 'picked') && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      msg.error ? reject(new Error(msg.error)) : resolve(msg.type === 'frame' ? msg.data : msg.hit);
    }
  });

  function ask(f, msg) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      f.contentWindow.postMessage({ ...msg, id }, '*');
    });
  }
  const tell = (f, msg) => f.contentWindow.postMessage(msg, '*');

  // Loads a shot into a frame unless it already holds it. Resolves once drawn.
  function load(f, name, force) {
    if (!force && f.dataset.shot === name && f._loaded) return f._loaded;
    f.dataset.shot = name;
    f._loaded = new Promise((resolve) => { f._ready = resolve; }).then((msg) => {
      if (msg.error) setStatus(`${name}: ${msg.error}`);
      return msg;
    });
    f.src = backend.shotUrl(name) + '?paused&v=' + Date.now();
    return f._loaded;
  }

  const visible = () => ui.frames.find((f) => f.classList.contains('on')) || ui.frames[0];
  const spare = () => ui.frames.find((f) => f !== visible());

  // Puts shot i on screen at local time t, playing or paused.
  async function show(i, t = 0, play = false) {
    if (i < 0 || i >= state.tl.items.length) return;
    const name = state.tl.items[i].name;
    const f = ui.frames.find((x) => x.dataset.shot === name && x._loaded) || spare();
    state.cur = i;
    state.t = Math.max(0, Math.min(t, shot().len));
    await load(f, name);
    if (state.cur !== i) return; // another shot was asked for meanwhile
    for (const x of ui.frames) x.classList.toggle('on', x === f);
    if (play) startClock(); else { stopClock(); tell(f, { type: 'seek', t: state.t }); }
    renderShot();
    drawTimeline();
    const next = state.tl.items[i + 1];
    if (next) load(spare(), next.name);
  }

  // ---- playback ----------------------------------------------------------
  function startClock() {
    state.playing = true;
    state.fresh = false;
    if (state.t >= shot().len) state.t = 0;
    state.playFrom = state.t;
    state.playStart = performance.now();
    tell(visible(), { type: 'play', t: state.t });
    cancelDraft();
    ui.play.textContent = '❚❚';
    requestAnimationFrame(tick);
  }

  function stopClock() {
    if (state.playing) tell(visible(), { type: 'pause' });
    state.playing = false;
    ui.play.textContent = '▶';
  }

  // The shot runs its own clock; this one only moves the playhead.
  function tick(now) {
    if (!state.playing) return;
    state.t = Math.min(shot().len, state.playFrom + (now - state.playStart) / 1000);
    if (state.t >= shot().len) { // the shot holds its last frame
      state.playing = false;
      ui.play.textContent = '▶';
    }
    drawPlayhead();
    if (state.playing) requestAnimationFrame(tick);
  }

  function seekGlobal(T) {
    const { index, t } = lib.locate(state.tl, T);
    state.fresh = true;
    show(index, t, false);
  }

  // → and Space: start the shot on screen if it has not run yet, else the next one.
  function forward() {
    if (state.fresh) return show(state.cur, 0, true);
    if (state.cur + 1 < state.tl.items.length) show(state.cur + 1, 0, true);
  }

  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('textarea, input, select') || !shot() || state.exporting || e.metaKey || e.ctrlKey) return;
    const k = e.key.toLowerCase();
    if (e.key === 'ArrowRight' || e.code === 'Space') { e.preventDefault(); forward(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(Math.max(0, state.cur - 1), 0, true); }
    else if (k === 'r') show(state.cur, 0, true);
    else if (k === 'k') state.playing ? (stopClock(), drawPlayhead()) : startClock();
    else if (k === 'f') toggleFullscreen();
  });
  ui.play.addEventListener('click', () => (state.playing ? stopClock() : startClock()));

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else ui.stage.requestFullscreen().catch((err) => setStatus('Fullscreen failed: ' + err.message));
  }
  ui.fullscreen.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', fit);

  // ---- project -----------------------------------------------------------
  async function openProject(dir) {
    try {
      const p = await backend.open(dir);
      state.project = { dir: p.dir, name: p.name };
      state.files = new Map(p.files.map((f) => [f.name, f.text]));
      state.order = lib.shotOrder([...state.files.keys()], p.order);
      state.comments = lib.readComments(p.comments);
      state.selected = null;
      state.pick = null;
      cancelDraft();
      rebuild();
      ui.folder.textContent = p.dir;
      ui.folder.title = p.dir;
      ui.empty.hidden = state.order.length > 0;
      ui.box.classList.toggle('on', state.order.length > 0);
      for (const el of [ui.reload, ui.export, ui.play, ui.fullscreen, ui.moveLeft, ui.moveRight, ui.duplicate, ui.del]) el.disabled = !state.order.length;
      ui.reload.disabled = false;
      if (dir) localStorage.setItem('lastDir', dir);
      for (const f of ui.frames) { f._loaded = null; f.dataset.shot = ''; }
      state.fresh = true;
      fit();
      renderComments();
      const total = lib.clock(state.tl.total);
      setStatus(`${state.order.length} shots, ${total}`);
      await show(Math.min(Math.max(state.cur, 0), state.order.length - 1), 0, false);
    } catch (err) {
      setStatus(String(err.message || err));
      if (state.autoRun) backend.finishLaunch(false, ui.status.textContent);
    }
  }

  // files + order -> timeline. Called after every edit.
  function rebuild() {
    state.tl = lib.timeline(state.order.map((name) => ({ name, ...lib.parseShot(state.files.get(name)) })));
    drawTimeline();
    renderShot();
  }

  // Writes a shot file, then reloads every frame that shows it.
  async function saveShot(name, text, keepT = true) {
    try {
      await backend.writeFile(name, text);
      state.files.set(name, text);
      rebuild();
      setStatus(`Saved ${name}`);
      for (const f of ui.frames) if (f.dataset.shot === name) f._loaded = null;
      if (shot() && shot().name === name) await show(state.cur, keepT ? state.t : 0, false);
    } catch (err) {
      setStatus(`Could not save ${name}: ${err.message || err}`);
      rebuild();
    }
  }

  async function saveOrder() {
    await backend.writeFile('shots.json', JSON.stringify({ order: state.order }, null, 2) + '\n');
    rebuild();
  }

  function fit() {
    const r = ui.stage.getBoundingClientRect();
    const pad = document.fullscreenElement ? 0 : 24;
    const scale = Math.max(0.05, Math.min((r.width - pad) / W, (r.height - pad) / H));
    state.scale = scale;
    for (const f of ui.frames) f.style.transform = `scale(${scale})`;
    ui.box.style.width = W * scale + 'px';
    ui.box.style.height = H * scale + 'px';
    drawBoxes();
    drawTimeline();
  }
  window.addEventListener('resize', fit);

  // ---- timeline ----------------------------------------------------------
  // px per second: zoom 1 fits the whole sequence.
  function pxPerSec() {
    const fitW = Math.max(200, ui.tracks.clientWidth - 16);
    const base = state.tl.total ? fitW / state.tl.total : 10;
    return base * Number(ui.zoom.value);
  }
  ui.zoom.addEventListener('input', drawTimeline);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function drawTimeline() {
    const px = pxPerSec();
    ui.lanes.style.width = Math.max(state.tl.total * px, ui.tracks.clientWidth - 16) + 'px';
    ui.laneShots.replaceChildren(...state.tl.items.map((s, i) => {
      const b = el('div', 'clip' + (i === state.cur ? ' selected' : ''));
      b.style.left = s.start * px + 'px';
      b.style.width = s.len * px + 'px';
      b.append(el('span', 'label', `${s.name.replace(/\.html$/, '')} · ${s.len}s`), el('span', 'handle'));
      b.title = `${s.name}: drag to reorder, drag the right edge to change the length`;
      b.addEventListener('pointerdown', (e) => dragShot(e, i, b));
      return b;
    }));
    ui.laneLines.replaceChildren(...state.tl.items.flatMap((s, si) => (s.cue || []).map((c, ci) => {
      const end = ci + 1 < s.cue.length ? s.cue[ci + 1] : s.len;
      const b = el('div', 'cue' + (si === state.cur ? ' current' : ''), (s.say && s.say[ci]) || `line ${ci + 1}`);
      b.style.left = (s.start + c) * px + 'px';
      b.style.width = Math.max(4, (end - c) * px - 2) + 'px';
      b.title = `${s.name} CUE[${ci}] = ${c}s` + (s.say && s.say[ci] ? `\n${s.say[ci]}` : '') + '\nDrag to move the line start';
      b.addEventListener('pointerdown', (e) => dragCue(e, si, ci, b));
      return b;
    })));
    ui.laneComments.replaceChildren(...state.comments.map((c) => {
      const s = state.tl.items.find((x) => x.name === c.shot);
      if (!s) return null;
      const m = el('div', 'mark' + (c.id === state.selected ? ' selected' : ''));
      m.style.left = (s.start + c.t) * px + 'px';
      m.title = c.body;
      m.addEventListener('click', () => selectComment(c));
      return m;
    }).filter(Boolean));
    drawPlayhead();
  }

  function drawPlayhead() {
    const s = shot();
    const T = s ? s.start + state.t : 0;
    ui.playhead.style.left = T * pxPerSec() + 'px';
    ui.time.textContent = s ? `${s.name}  ${lib.clock(state.t)} / ${lib.clock(s.len)}   ·   ${lib.clock(T)} / ${lib.clock(state.tl.total)}` : '';
    drawBoxes();
  }

  const laneX = (e) => e.clientX - ui.lanes.getBoundingClientRect().left;

  // Click empty lane space to seek.
  ui.lanes.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.clip, .cue, .mark') || state.exporting) return;
    seekGlobal(laneX(e) / pxPerSec());
  });

  // Body drag reorders, right edge drag sets LEN, a plain click seeks.
  function dragShot(e, i, b) {
    if (state.exporting) return;
    e.preventDefault();
    const s = state.tl.items[i];
    const edge = e.target.classList.contains('handle');
    const x0 = e.clientX;
    const px = pxPerSec();
    let moved = false;
    b.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      const dx = ev.clientX - x0;
      if (Math.abs(dx) > 4) moved = true;
      if (!moved) return;
      if (edge) {
        s.len = lib.clampLen(s.len + dx / px, s.cue);
        b.style.width = s.len * px + 'px';
        b.querySelector('.label').textContent = `${s.name.replace(/\.html$/, '')} · ${s.len}s`;
      } else b.style.transform = `translateX(${dx}px)`;
    };
    const onUp = async (ev) => {
      b.removeEventListener('pointermove', onMove);
      b.removeEventListener('pointerup', onUp);
      if (!moved) return seekGlobal(laneX(ev) / px);
      if (edge) {
        try { return await saveShot(s.name, lib.setLen(state.files.get(s.name), s.len)); }
        catch (err) { setStatus(err.message); rebuild(); return; }
      }
      // drop position: the shot whose middle the pointer passed
      const T = laneX(ev) / px;
      let to = state.tl.items.findIndex((x) => T < x.start + x.len / 2);
      if (to < 0) to = state.tl.items.length;
      if (to > i) to--;
      if (to === i) return drawTimeline();
      const name = s.name;
      state.order = lib.move(state.order, i, to);
      await saveOrder();
      state.cur = state.order.indexOf(name);
      show(state.cur, 0, false);
    };
    b.addEventListener('pointermove', onMove);
    b.addEventListener('pointerup', onUp);
  }

  function dragCue(e, si, ci, b) {
    if (state.exporting) return;
    e.preventDefault();
    const s = state.tl.items[si];
    const x0 = e.clientX;
    const px = pxPerSec();
    const from = s.cue[ci];
    let moved = false;
    b.setPointerCapture(e.pointerId);
    const onMove = (ev) => {
      const dx = ev.clientX - x0;
      if (Math.abs(dx) > 3) moved = true;
      if (!moved) return;
      s.cue = lib.moveCue(s.cue, ci, from + dx / px, s.len);
      b.style.left = (s.start + s.cue[ci]) * px + 'px';
      b.title = `${s.name} CUE[${ci}] = ${s.cue[ci]}s`;
      setStatus(`${s.name} CUE[${ci}] = ${s.cue[ci]}s`);
    };
    const onUp = () => {
      b.removeEventListener('pointermove', onMove);
      b.removeEventListener('pointerup', onUp);
      if (!moved) { state.fresh = true; return show(si, s.cue[ci], false); }
      state.cur = si;
      saveShot(s.name, lib.setCue(state.files.get(s.name), s.cue), false).then(() => show(si, s.cue[ci], false));
    };
    b.addEventListener('pointermove', onMove);
    b.addEventListener('pointerup', onUp);
  }

  // ---- shot panel ----------------------------------------------------------
  function renderShot() {
    const s = shot();
    ui.shotPanel.hidden = !s;
    if (!s) return;
    ui.shotName.textContent = s.name;
    if (document.activeElement !== ui.shotLen) ui.shotLen.value = s.len;
    const missing = [!s.cue && '`const CUE = [...]`', !lib.parseShot(state.files.get(s.name)).len && '`const LEN = n`'].filter(Boolean);
    ui.shotWarn.hidden = !missing.length;
    ui.shotWarn.textContent = missing.length ? `This shot has no ${missing.join(' or ')} line, so it cannot be edited here.` : '';
    ui.shotLen.disabled = missing.length > 0;
    if (ui.lines.contains(document.activeElement)) return; // do not rebuild under the cursor
    ui.lines.replaceChildren(...(s.cue || []).map((c, i) => {
      const tr = el('tr');
      const at = el('input');
      at.type = 'number'; at.step = '0.1'; at.min = '0'; at.value = c;
      at.addEventListener('change', () => {
        const cue = lib.moveCue(s.cue, i, Number(at.value), s.len);
        saveShot(s.name, lib.setCue(state.files.get(s.name), cue));
      });
      const say = el('input');
      say.value = (s.say && s.say[i]) || '';
      say.placeholder = `line ${i + 1}`;
      say.addEventListener('change', () => {
        const lines = s.cue.map((_, j) => (j === i ? say.value : (s.say && s.say[j]) || ''));
        saveShot(s.name, lib.setSay(state.files.get(s.name), lines));
      });
      const go = () => { state.fresh = true; show(state.cur, s.cue[i], false); };
      at.addEventListener('focus', go);
      const td1 = el('td'); td1.append(at);
      const td2 = el('td'); td2.append(say);
      tr.append(td1, td2);
      return tr;
    }));
  }

  ui.shotLen.addEventListener('change', () => {
    const s = shot();
    saveShot(s.name, lib.setLen(state.files.get(s.name), lib.clampLen(Number(ui.shotLen.value), s.cue)));
  });

  ui.moveLeft.addEventListener('click', () => reorder(-1));
  ui.moveRight.addEventListener('click', () => reorder(1));
  async function reorder(d) {
    const to = state.cur + d;
    if (to < 0 || to >= state.order.length) return;
    state.order = lib.move(state.order, state.cur, to);
    state.cur = to;
    await saveOrder();
    show(state.cur, 0, false);
  }

  ui.duplicate.addEventListener('click', async () => {
    const s = shot();
    const name = lib.duplicateName(s.name, [...state.files.keys()]);
    await backend.writeFile(name, state.files.get(s.name));
    state.files.set(name, state.files.get(s.name));
    state.order.splice(state.cur + 1, 0, name);
    await saveOrder();
    setStatus(`Duplicated ${s.name} as ${name}`);
    show(state.cur + 1, 0, false);
  });

  ui.del.addEventListener('click', async () => {
    const s = shot();
    if (!(await confirmBox(`Move ${s.name} to .trash/ in the shot folder?`))) return;
    try {
      await backend.trash(s.name);
      state.files.delete(s.name);
      state.order = state.order.filter((n) => n !== s.name);
      for (const f of ui.frames) if (f.dataset.shot === s.name) { f.dataset.shot = ''; f._loaded = null; }
      await saveOrder();
      setStatus(`Moved ${s.name} to .trash/`);
      if (state.order.length) show(Math.min(state.cur, state.order.length - 1), 0, false);
    } catch (err) {
      setStatus('Could not delete: ' + (err.message || err));
    }
  });

  function confirmBox(text) {
    return T ? T.dialog.ask(text) : Promise.resolve(window.confirm(text));
  }

  // ---- picture clicks: comments and text --------------------------------
  for (const r of document.querySelectorAll('input[name=tool]')) {
    r.addEventListener('change', () => { state.tool = r.value; cancelDraft(); cancelPick(); });
  }

  const visibleComments = () => {
    const s = shot();
    return state.comments.filter((c) => c.id === state.selected || (s && c.shot === s.name && Math.abs(c.t - state.t) < 0.5));
  };

  function drawBoxes() {
    ui.overlay.replaceChildren();
    const k = state.scale || 1;
    const add = (rect, cls) => {
      const b = el('div', 'box ' + cls);
      Object.assign(b.style, { left: rect.x * k + 'px', top: rect.y * k + 'px', width: rect.w * k + 'px', height: rect.h * k + 'px' });
      ui.overlay.append(b);
    };
    for (const c of visibleComments()) if (c.rect) add(c.rect, c.id === state.selected ? 'selected' : '');
    if (state.draft && state.draft.rect) add(state.draft.rect, 'draft');
    if (state.pick && shot() && state.pick.shot === shot().name) add(state.pick.rect, 'pick');
  }

  const scenePoint = (e) => {
    const r = ui.overlay.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  let dragFrom = null;
  ui.overlay.addEventListener('pointerdown', async (e) => {
    if (!shot() || state.exporting || document.fullscreenElement) return;
    stopClock();
    drawPlayhead();
    const p = scenePoint(e);
    if (state.tool === 'text') return pickText(p);
    dragFrom = p;
    ui.overlay.setPointerCapture(e.pointerId);
  });
  ui.overlay.addEventListener('pointermove', (e) => {
    if (!dragFrom) return;
    state.draft = { shot: shot().name, t: state.t, rect: lib.normalizeRect(dragFrom, scenePoint(e), state.scale, W, H) };
    drawBoxes();
  });
  ui.overlay.addEventListener('pointerup', () => {
    if (!dragFrom) return;
    dragFrom = null;
    if (!state.draft || state.draft.rect.w < 4 || state.draft.rect.h < 4) state.draft = { shot: shot().name, t: state.t, rect: null };
    const r = state.draft.rect;
    ui.where.textContent = `${state.draft.shot} at ${lib.clock(state.draft.t)}` + (r ? `, area ${r.x},${r.y} ${r.w}×${r.h}` : ', whole frame');
    ui.form.hidden = false;
    ui.body.focus();
    drawBoxes();
  });

  async function pickText(p) {
    const s = shot();
    try {
      const hit = await ask(visible(), { type: 'pick', t: state.t, x: p.x / state.scale, y: p.y / state.scale });
      if (!hit) return cancelPick(), setStatus('No text there.');
      state.pick = { shot: s.name, ...hit };
      ui.textWhere.textContent = `${s.name}` + (hit.line ? `, line ${hit.line}` : '');
      ui.textValue.value = hit.text.replace(/ /g, ' ');
      ui.textPanel.hidden = false;
      ui.textValue.focus();
      ui.textValue.select();
      drawBoxes();
    } catch (err) {
      setStatus(String(err.message || err));
    }
  }

  function cancelPick() {
    state.pick = null;
    ui.textPanel.hidden = true;
    drawBoxes();
  }
  ui.textCancel.addEventListener('click', cancelPick);
  ui.textValue.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancelPick(); });
  ui.textPanel.addEventListener('submit', (e) => {
    e.preventDefault();
    const p = state.pick;
    if (!p) return;
    try {
      const text = lib.replaceLiteral(state.files.get(p.shot), p.text, ui.textValue.value, p.line);
      cancelPick();
      saveShot(p.shot, text);
    } catch (err) {
      setStatus(err.message);
    }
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
    state.comments = lib.addComment(state.comments, { ...state.draft, body: ui.body.value });
    cancelDraft();
    await saveComments();
  });
  ui.body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ui.form.requestSubmit();
    if (e.key === 'Escape') cancelDraft();
  });

  async function saveComments() {
    renderComments();
    drawTimeline();
    try {
      await backend.writeFile('comments.json', JSON.stringify(lib.commentsFile(state.comments), null, 2) + '\n');
      setStatus(`Saved ${state.comments.length} comments to comments.json`);
    } catch (err) {
      setStatus('Could not save comments: ' + (err.message || err));
    }
  }

  function selectComment(c) {
    state.selected = c.id;
    renderComments();
    const i = state.order.indexOf(c.shot);
    if (i >= 0) { state.fresh = true; show(i, c.t, false); }
  }

  function renderComments() {
    ui.count.textContent = state.comments.length ? `(${state.comments.length})` : '';
    ui.list.replaceChildren(...state.comments.map((c) => {
      const li = el('li', c.id === state.selected ? 'selected' : '');
      const meta = el('div', 'meta');
      const gone = !state.files.has(c.shot);
      const at = el('span', 'mono', `${(c.shot || '?').replace(/\.html$/, '')} ${lib.clock(c.t)}` + (c.rect ? '' : ' · frame') + (gone ? ' · shot gone' : ''));
      const del = el('button', 'delete', '✕');
      del.title = 'Delete';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        state.comments = lib.removeComment(state.comments, c.id);
        saveComments();
      });
      meta.append(at, del);
      li.append(meta, el('div', 'body', c.body));
      li.addEventListener('click', () => selectComment(c));
      return li;
    }));
  }

  // ---- export ------------------------------------------------------------
  // Every shot in order, frame by frame through the hidden frame, into one mp4.
  async function exportVideo() {
    const fps = Number(ui.fps.value);
    const plan = state.tl.items.map((s) => ({ ...s, frames: lib.frameCount(s.len, fps) }));
    const frames = plan.reduce((n, s) => n + s.frames, 0);
    stopClock();
    setExporting(true);
    let paths;
    const f = spare();
    try {
      paths = await backend.startExport({ fps, width: W, height: H });
      let done = 0;
      for (const s of plan) {
        const ready = await load(f, s.name);
        if (ready.error) throw new Error(`${s.name}: ${ready.error}`);
        for (let k = 0; k < s.frames && !state.cancelled; k++) {
          const buf = await ask(f, { type: 'seek', t: k / fps, capture: true });
          await backend.sendFrame(buf);
          done++;
          ui.progress.value = done / frames;
          if (done % fps === 0) setStatus(`Rendering ${s.name}, frame ${done} / ${frames}`);
        }
        if (state.cancelled) break;
      }
      if (state.cancelled) {
        await backend.cancelExport();
        setStatus('Export cancelled.');
        return;
      }
      setStatus('Finishing mp4…');
      // captions on the exported clock: each shot lasts frames/fps there
      let at = 0;
      const tl = { items: plan.map((s) => { const x = { ...s, start: at }; at += s.frames / fps; return x; }), total: at };
      const caps = lib.captions(tl);
      const result = await backend.finishExport({
        srt: caps.length ? lib.toSrt(caps) : null,
        fcpxml: lib.toFcpxml({ name: state.project.name, fps, frames, width: W, height: H, mediaPath: paths.video }),
      });
      showResult(result);
      return result;
    } catch (err) {
      if (paths) await backend.cancelExport().catch(() => {});
      setStatus('Export failed: ' + (err.message || err));
    } finally {
      setExporting(false);
      const next = state.tl.items[state.cur + 1];
      if (next) load(f, next.name);
    }
  }

  // One frame as png, for a --frame run.
  async function snapshot(name, t) {
    const f = spare();
    const ready = await load(f, name);
    if (ready.error) throw new Error(`${name}: ${ready.error}`);
    const buf = await ask(f, { type: 'seek', t, capture: true });
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf), W, H), 0, 0);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
    return backend.saveSnapshot(await blob.arrayBuffer());
  }

  function showResult(result) {
    ui.status.replaceChildren('Exported ');
    for (const path of [result.video, result.srt, result.fcpxml].filter(Boolean)) {
      const a = el('a', '', path.split(/[\\/]/).pop());
      a.href = '#';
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
    for (const b of [ui.export, ui.reload, ui.open, ui.play, ui.fps, ui.moveLeft, ui.moveRight, ui.duplicate, ui.del]) b.disabled = on;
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
      if (dir) { state.cur = 0; openProject(dir); }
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
    backend.launchArgs().then(async (args) => {
      const headless = args.export || args.frame != null;
      state.autoRun = headless && !!args.dir;
      if (args.fps) ui.fps.value = String(args.fps);
      if (headless && !args.dir) return backend.finishLaunch(false, 'usage: akbun-edithtmlvideo [--export | --shot <sNN.html> --frame <t> --out <png>] <folder>');
      const start = args.dir || localStorage.getItem('lastDir');
      if (!start) return;
      const timer = state.autoRun && setTimeout(() => backend.finishLaunch(false, 'The shots did not load within 10 minutes.'), 600000);
      await openProject(start);
      clearTimeout(timer);
      if (!state.autoRun || !state.order.length) return;
      try {
        if (args.export) {
          const result = await exportVideo();
          return backend.finishLaunch(!!result, result ? result.video : ui.status.textContent);
        }
        const name = args.shot || state.order[0];
        if (!state.files.has(name)) throw new Error(`no shot ${name}`);
        backend.finishLaunch(true, await snapshot(name, args.frame));
      } catch (err) {
        backend.finishLaunch(false, String(err.message || err));
      }
    });
  } else {
    openProject();
  }
})();
