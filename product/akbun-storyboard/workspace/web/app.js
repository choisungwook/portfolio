// akbun-storyboard board. Plain JS, no build step. Every write goes through
// POST /api/op/<name>, the same operations the CLI and MCP server expose.
'use strict';

const { CARD, snap, connector, gapAt, bounds, frameAt, sceneAt } = boardLib;
const $ = (q) => document.querySelector(q);
const board = $('#board'), world = $('#world');
const recall = (k) => { try { return localStorage.getItem('sb.' + k); } catch { return null; } };
const remember = (k, v) => { try { localStorage.setItem('sb.' + k, v); } catch { /* storage blocked */ } };

const S = {
  projects: [], pid: Number(recall('pid')) || null, p: null, ideas: [], rev: -1,
  sel: new Set(), // keys such as "scene:3" and "idea:5"
  panel: null, // null | scene | comments | project | storage | agent
  page: recall('page') === 'sheets' ? 'sheets' : 'board', sheet: null, // the open sheet's id
  view: { x: 0, y: 0, z: 1 }, undo: [], drag: null, pin: null, keyframeId: null, resolved: false,
};

// ---------- helpers ----------
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(5)) if (c != null && c !== false && c !== '') n.append(c instanceof Node ? c : String(c));
  return n;
}
const icon = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.innerHTML = d; return s; };
const ICON = {
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>', plus: '<path d="M8 3v10M3 8h10"/>', minus: '<path d="M3 8h10"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>', chat: '<path d="M2.5 3.5h11v7.5H7L4 13.5V11H2.5z"/>', check: '<path d="M3 8.5 6.5 12 13 4.5"/>',
  redo: '<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5"/>',
};
const iconBtn = (name, label, onclick, cls = '') => el('button', { type: 'button', class: 'icon-btn ' + cls, title: label, 'aria-label': label, onclick }, icon(ICON[name]));
const btn = (label, onclick, cls = '') => el('button', { type: 'button', class: 'btn ' + cls, onclick }, label);
const fmtBytes = (b) => (b >= 1 << 30 ? (b / (1 << 30)).toFixed(1) + ' GB' : b >= 1 << 20 ? (b / (1 << 20)).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : (b || 0) + ' B');
const fmt = (sec) => { sec = Math.round(sec || 0); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const typing = (root = document) => { const a = document.activeElement; return !!a && root.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };

let toastTimer;
function toast(text, bad = false) {
  const t = $('#toast');
  t.textContent = text; t.classList.toggle('bad', bad); t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 2500);
}

// The app window has no native confirm or prompt, so questions use a dialog of the page.
// Resolves to the text (or true without an input), or null when cancelled.
function ask({ title, text = '', input = null, ok = 'OK', danger = false }) {
  const d = $('#dialog'), i = $('#dialog-input'), b = $('#dialog-ok');
  $('#dialog-title').textContent = title;
  $('#dialog-text').textContent = text;
  i.hidden = input == null; i.value = input ?? '';
  b.textContent = ok; b.classList.toggle('danger', danger); b.classList.toggle('primary', !danger);
  d.returnValue = '';
  d.showModal();
  (input == null ? b : i).focus();
  return new Promise((res) => { d.addEventListener('close', () => res(d.returnValue === 'ok' ? (input == null ? true : i.value.trim()) : null), { once: true }); });
}

async function send(path, options = {}) {
  const r = await fetch(path, { method: 'POST', ...options, headers: { 'X-Storyboard': '1', ...options.headers } });
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const api = (op, args = {}) => send('/api/op/' + op, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
const upload = async (file) => (await send('/api/media?' + new URLSearchParams({ name: file.name || 'pasted.png', project_id: S.pid }), { body: file })).id;

async function run(fn) {
  let out;
  try { out = await fn(); } catch (e) { toast(e.message, true); }
  await refresh();
  return out;
}
// undo: the operations that put things back, as [name, args] pairs, or a function.
const change = (undo, fn) => run(async () => { const out = await fn(); S.undo.push(undo); if (S.undo.length > 50) S.undo.shift(); return out; });
function undo() {
  const ops = S.undo.pop();
  if (!ops) return toast('Nothing to undo');
  if (typeof ops === 'function') return ops();
  run(async () => { for (const [op, args] of ops) await api(op, args); toast('Undone'); });
}

// Debounced writes for panel fields: typing never waits for the server.
const timers = {};
function saveLater(op, row, key, value) {
  row[key] = value;
  const id = `${op}:${row.id}:${key}`;
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => api(op, { id: row.id, [key]: value }).catch((e) => toast(e.message, true)), 450);
}

// ---------- data ----------
const scenes = () => S.p?.scenes || [];
const notes = () => S.p?.ideas || [];
const keyOf = (type, row) => `${type}:${row.id}`;
const rowOf = (key) => { const [type, id] = key.split(':'); return (type === 'scene' ? scenes() : notes()).find((r) => r.id === Number(id)); };
const all = () => [...scenes().map((r) => ({ key: keyOf('scene', r), type: 'scene', row: r })), ...notes().map((r) => ({ key: keyOf('idea', r), type: 'idea', row: r }))];
const picked = () => all().filter((i) => S.sel.has(i.key));
const onlyScene = () => { const p = picked(); return p.length === 1 && p[0].type === 'scene' ? p[0].row : null; };
const sectionTitle = (key) => S.p.parts.find((x) => x.key === key)?.title || key;

let refreshing = null, again = false;
function refresh() { // one at a time; a request during a refresh runs once more after it
  if (refreshing) { again = true; return refreshing; }
  refreshing = (async () => {
    do { again = false; await load().catch((e) => toast(e.message, true)); } while (again);
  })().finally(() => { refreshing = null; });
  return refreshing;
}
async function load() {
  S.projects = await api('project_list');
  if (!S.projects.some((p) => p.id === S.pid)) S.pid = S.projects[0]?.id ?? null;
  const before = S.p?.id;
  S.p = S.pid ? await api('project_get', { id: S.pid }) : null;
  S.inbox = (await api('idea_list')).filter((i) => i.project_id == null);
  for (const key of S.sel) if (!S.p || !rowOf(key)) S.sel.delete(key);
  render();
  if (S.p && S.p.id !== before) {
    let v = null;
    try { v = JSON.parse(recall('view.' + S.pid)); } catch { /* fall through to fit */ }
    if (v && v.z) { S.view = v; applyView(); } else fit(false);
  }
}
function openProject(id) {
  S.pid = id; S.sel.clear(); S.panel = null; S.undo = []; S.sheet = null;
  remember('pid', id);
  return refresh();
}

// Poll the store revision so CLI and MCP edits show up without a reload.
async function poll() {
  if (S.drag) return; // fresh rows would carry the old positions; the next poll catches up
  try {
    const { rev, show } = await (await fetch('/api/rev')).json();
    if (rev !== S.rev) { S.rev = rev; await refresh(); }
    if (show && String(show.n) !== recall('show')) { // an agent asked to bring something into view
      remember('show', show.n);
      if (show.project_id !== S.pid) await openProject(show.project_id);
      if (show.sheet_id) S.sheet = show.sheet_id;
      setPage(show.sheet_id ? 'sheets' : 'board');
      if (show.sheet_id) return;
      const key = show.scene_id ? `scene:${show.scene_id}` : show.idea_id ? `idea:${show.idea_id}` : null;
      if (key) { select([key]); reveal(key, READ); } else fit();
    }
  } catch { /* server stopped; keep the page */ }
}

// ---------- view ----------
function applyView() {
  const { x, y, z } = S.view;
  world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
  world.style.setProperty('--k', Math.max(1, 0.7 / z)); // lines stay visible
  world.style.setProperty('--far', Math.max(1, Math.min(4, 0.6 / z))); // so do numbers and sections
  world.dataset.lod = z < 0.4 ? 'far' : z < 0.75 ? 'mid' : 'near';
  let step = 40 * z;
  while (step < 20) step *= 2;
  board.style.backgroundSize = `${step}px ${step}px`;
  board.style.backgroundPosition = `${x - step / 2}px ${y - step / 2}px`;
  $('#btn-100').textContent = `${Math.round(z * 100)}%`;
  placeTools();
  clearTimeout(timers.view);
  timers.view = setTimeout(() => S.pid && remember('view.' + S.pid, JSON.stringify(S.view)), 300);
}
const viewH = () => innerHeight - 40; // the page bar; --bar in style.css
const toWorld = (cx, cy) => ({ x: (cx - S.view.x) / S.view.z, y: (cy - S.view.y) / S.view.z });
const centre = () => toWorld(innerWidth / 2, viewH() / 2);
function zoomAt(cx, cy, z) {
  z = Math.max(0.08, Math.min(3, z));
  const w = toWorld(cx, cy);
  S.view = { x: cx - w.x * z, y: cy - w.y * z, z };
  applyView();
}
const zoomBy = (f) => zoomAt(innerWidth / 2, viewH() / 2, S.view.z * f);

let glide = 0;
function goTo(to, animate = true) {
  cancelAnimationFrame(glide);
  if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) { S.view = to; return applyView(); }
  const from = { ...S.view }, t0 = performance.now();
  const step = (t) => {
    const p = Math.max(0, Math.min(1, (t - t0) / 220)), e = 1 - (1 - p) ** 3;
    S.view = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, z: from.z + (to.z - from.z) * e };
    applyView();
    if (p < 1) glide = requestAnimationFrame(step);
  };
  glide = requestAnimationFrame(step);
}
const boxOf = (key) => {
  const r = rowOf(key), n = nodes.get(key)?.node;
  return key.startsWith('scene') ? { x: r.x, y: r.y, w: CARD.w, h: CARD.h } : { x: r.x, y: r.y, w: r.w || 220, h: n?.offsetHeight || 60 };
};
const panelWidth = () => ($('#panel').hidden || innerWidth < 760 ? 0 : 344);
function fit(animate = true) {
  if (!all().length) return goTo({ x: innerWidth / 2 - CARD.w / 2, y: viewH() / 2 - CARD.h / 2, z: 1 }, false);
  const b = bounds(all().map((i) => boxOf(i.key))), pad = 70, w = innerWidth - panelWidth();
  const z = Math.max(0.08, Math.min(1, (w - pad * 2) / b.w, (viewH() - pad * 2) / (b.h + 40)));
  goTo({ x: (w - b.w * z) / 2 - b.x * z, y: (viewH() - (b.h - 30) * z) / 2 - b.y * z, z }, animate);
}
// Bring the selected cards to the middle at the current zoom, or the whole board when nothing is selected.
function recentre() {
  const keys = [...S.sel].filter(rowOf);
  if (!keys.length) return fit();
  const b = bounds(keys.map(boxOf)), z = S.view.z;
  goTo({ x: (innerWidth - panelWidth()) / 2 - (b.x + b.w / 2) * z, y: viewH() / 2 - (b.y + b.h / 2) * z, z });
}
// Move the view only when the card is out of sight. Pass READ when its words must be legible too.
const READ = 0.75;
function reveal(key, minZoom = 0) {
  if (!rowOf(key)) return;
  const b = boxOf(key), z = Math.max(S.view.z, minZoom), w = innerWidth - panelWidth();
  const x = b.x * S.view.z + S.view.x, y = b.y * S.view.z + S.view.y;
  if (z === S.view.z && x > 20 && y > 70 && x + b.w * z < w - 20 && y + b.h * z < viewH() - 60) return;
  goTo({ x: w / 2 - (b.x + b.w / 2) * z, y: viewH() / 2 - (b.y + b.h / 2) * z, z });
}

// ---------- cards ----------
const nodes = new Map(); // key -> {node, sig}; an unchanged card keeps its element
let gaps = [];

function render() {
  if (S.drag) return; // the drag ends with a refresh of its own
  const p = S.p;
  $('#project').hidden = !p;
  if (p) {
    $('#project-title').textContent = p.title || 'Untitled';
    $('#project-stats').textContent = `${count(scenes().length, 'scene')}, ${fmt(p.total_dur)}`;
    document.title = p.title || 'akbun-storyboard';
  }
  for (const id of ['corner', 'dock', 'zoom', 'pages']) $('#' + id).hidden = !p;
  renderEmpty();
  renderSheets();
  const seen = new Set();
  let part = '';
  for (const { key, type, row } of all()) {
    seen.add(key);
    const heading = type === 'scene' && row.part && row.part !== part ? sectionTitle(row.part) : '';
    if (type === 'scene') part = row.part;
    const open = type === 'scene' ? p.comments.filter((c) => c.scene_id === row.id && !c.resolved).length : 0;
    const music = type === 'scene' ? p.music.filter((m) => m.from_scene === row.number).map((m) => m.title || m.mood || m.key) : [];
    const sig = type === 'scene'
      ? JSON.stringify([row.number, row.dur, row.media_id, row.description, row.narration, row.shot, row.move, row.status, row.sfx, heading, open, music])
      : JSON.stringify([row.body, row.media_id, row.w]);
    const old = nodes.get(key);
    if (old && old.sig !== sig && !typing(old.node)) {
      const img = old.node.querySelector('img');
      const node = type === 'scene' ? sceneNode(row, heading, open, music, img) : noteNode(row, img);
      old.node.replaceWith(node);
      nodes.set(key, { node, sig });
    } else if (!old) {
      const node = type === 'scene' ? sceneNode(row, heading, open, music) : noteNode(row);
      $('#items').append(node);
      nodes.set(key, { node, sig });
    }
    const { node } = nodes.get(key);
    node.dataset.key = key;
    node.style.left = row.x + 'px';
    node.style.top = row.y + 'px';
  }
  for (const [key, { node }] of nodes) if (!seen.has(key)) { node.remove(); nodes.delete(key); }
  renderLines();
  renderSelection();
  if (pressed || typing($('#panel'))) stalePanel = true; else renderPanel();
  const open = p ? p.comments.filter((c) => !c.resolved).length : 0;
  $('#btn-comments').replaceChildren(icon(ICON.chat), open ? String(open) : '');
  $('#btn-play').disabled = !scenes().some((s) => s.dur > 0);
}

// Reuse the element that already shows this image, so an edit does not load it again.
function picture(row, alt, old) {
  const src = `/media/${row.media_id}`;
  if (old?.getAttribute('src') === src) return old;
  return el('img', { src, alt, draggable: false, decoding: 'async', onload: placeTools });
}

function sceneNode(s, heading, open, music, img) {
  const sounds = [...music, ...(s.sfx || [])];
  const camera = [s.shot, s.move].filter(Boolean).join(', '), sound = sounds.length ? `♪ ${sounds.join(', ')}` : '';
  const words = (cls, key, text, hint) => el('div', { class: cls + (text ? '' : ' none'), 'data-edit': key }, text || hint);
  return el('article', { class: 'item card', tabIndex: 0, 'aria-label': `Scene ${s.number}` },
    heading && el('div', { class: 'section', 'data-edit': 'section', title: heading }, heading),
    el('div', { class: 'frame' },
      s.media_id ? picture(s, `Scene ${s.number}`, img) : el('div', { class: 'blank' }, 'Drop or paste a picture'),
      el('span', { class: 'number', 'data-edit': 'number', title: 'Place in the play order' }, s.number),
      el('div', { class: 'marks' },
        s.status === 'changes' && el('span', { class: 'mark changes', title: 'Needs changes' }, icon(ICON.redo)),
        s.status === 'approved' && el('span', { class: 'mark approved', title: 'Approved' }, icon(ICON.check)),
        open > 0 && el('button', { class: 'mark comments', title: count(open, 'open comment'), 'aria-label': count(open, 'open comment'), onclick: () => { select([keyOf('scene', s)]); setPanel('scene'); } }, open)),
      el('span', { class: 'dur', 'data-edit': 'dur', title: 'Length in seconds' }, `${s.dur}s`)),
    el('div', { class: 'words' },
      words('what', 'description', s.description, 'What we see'),
      words('said', 'narration', s.narration, 'What we hear'),
      (camera || sound) && el('div', { class: 'how', title: `${camera} ${sound}`.trim() }, camera, sound && el('span', { class: camera ? 'sound' : '' }, sound))));
}

function noteNode(i, img) {
  const n = el('article', { class: 'item note' + (i.media_id ? ' picture' : ''), tabIndex: 0, 'aria-label': 'Note' },
    i.media_id && picture(i, 'Reference picture', img),
    el('div', { class: 'body' + (i.body ? '' : ' none'), 'data-edit': 'body' }, i.body || (i.media_id ? 'Add a caption' : 'Write a note')),
    el('span', { class: 'grip', title: 'Drag to resize' }));
  n.style.width = (i.w || 220) + 'px';
  return n;
}

function renderLines() {
  const list = scenes();
  gaps = list.slice(1).map((s, i) => ({ after: list[i].id, before: s.id, ...connector(list[i], s) }));
  const NS = 'http://www.w3.org/2000/svg';
  $('#lines').replaceChildren(...gaps.map((g) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', g.d); return p; }));
  if (S.drag) return;
  $('#gaps').replaceChildren(...gaps.map((g, i) => {
    const b = el('button', { class: 'gap', title: 'Add a scene here', 'aria-label': `Add a scene after scene ${i + 1}`, onclick: () => addScene(g.after) }, icon(ICON.plus));
    b.style.left = g.mid.x + 'px'; b.style.top = g.mid.y + 'px';
    return b;
  }));
}

function renderEmpty() {
  const e = $('#empty');
  e.hidden = !!S.p && all().length > 0;
  if (e.hidden) return;
  e.replaceChildren(...(S.p
    ? [el('h2', {}, 'Draw the first scene'), el('p', {}, 'Add a scene, drop pictures anywhere, or ask an agent to draft the board.'), el('div', { class: 'row' }, btn('Add scene', () => addScene(), 'primary'), btn('Connect AI', () => setPanel('agent')))]
    : [el('h2', {}, 'Start a storyboard'), el('p', {}, 'One board per video. Scenes, pictures and notes go anywhere on it.'), el('div', { class: 'row' }, btn('New storyboard', newProject, 'primary'), btn('Open a .zip', openZip))]));
}

// ---------- selection ----------
function select(keys) {
  const scene = onlyScene()?.id;
  S.sel = new Set(keys);
  if (onlyScene()?.id !== scene) { S.pin = null; S.keyframeId = null; }
  if (S.panel === 'scene' && !onlyScene()) S.panel = null;
  renderSelection();
  renderPanel();
}
function renderSelection() {
  for (const [key, { node }] of nodes) node.classList.toggle('on', S.sel.has(key));
  const items = picked(), t = $('#tools');
  t.hidden = !items.length || !!S.drag;
  if (t.hidden) return;
  const one = items.length === 1 ? items[0] : null;
  t.replaceChildren(...[
    !one && el('span', { class: 'count muted' }, `${items.length} selected`),
    items.every((i) => i.type === 'idea') && btn(one ? 'Make scene' : 'Make scenes', () => notesToScenes(items.map((i) => i.row))),
    one && btn(one.row.media_id ? 'Replace picture' : 'Add picture', () => pickImage((id) => setImage(one.key, id))),
    one?.type === 'scene' && btn('Details', () => setPanel(S.panel === 'scene' ? null : 'scene')),
    iconBtn('trash', 'Delete', removeSelected, 'danger'),
  ].filter(Boolean));
  placeTools();
}
function placeTools() {
  const t = $('#tools');
  if (t.hidden || !S.sel.size) return;
  const b = bounds([...S.sel].filter(rowOf).map(boxOf)), { x, y, z } = S.view;
  const left = (b.x + b.w / 2) * z + x - t.offsetWidth / 2;
  // A section title sits on top of its first card; stay clear of it.
  const titles = [...S.sel].map((k) => nodes.get(k)?.node.querySelector('.section')?.getBoundingClientRect().top).filter(Boolean);
  const above = Math.min(b.y * z + y, ...titles) - t.offsetHeight - 12, below = (b.y + b.h) * z + y + 12;
  t.style.left = Math.max(12, Math.min(innerWidth - t.offsetWidth - 12, left)) + 'px';
  t.style.top = (above > 60 ? above : Math.min(below, viewH() - 110)) + 'px';
}

// ---------- mouse and touch ----------
board.addEventListener('pointerdown', (e) => {
  if (S.drag || e.button > 1 || (e.button === 0 && e.target.closest('textarea, input, button'))) return;
  const node = e.button === 0 ? e.target.closest('.item') : null;
  if (typing()) document.activeElement.blur();
  closeMenu();
  cancelAnimationFrame(glide);
  const d = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, target: e.target };
  if (node) {
    const key = node.dataset.key;
    d.was = S.sel.has(key);
    if (e.shiftKey) { const s = new Set(S.sel); if (d.was) s.delete(key); else s.add(key); select(s); } else if (!d.was) select([key]);
    d.kind = e.target.classList.contains('grip') ? 'resize' : 'move';
    d.key = key;
    d.from = new Map([...S.sel].map((k) => [k, { x: rowOf(k).x, y: rowOf(k).y, w: rowOf(k).w || 220 }]));
  } else {
    d.kind = e.button === 1 ? 'zoom' : e.shiftKey ? 'marquee' : 'pan';
    d.last = e.clientY;
    d.view = { ...S.view };
  }
  S.drag = d;
  board.setPointerCapture(e.pointerId);
});
board.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no autoscroll in browsers

board.addEventListener('pointermove', (e) => {
  const d = S.drag;
  if (!d || e.pointerId !== d.id) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if (!d.moved) {
    if (Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    if (d.kind === 'pan') board.classList.add('panning');
    if (d.kind === 'move') { $('#gaps').replaceChildren(); for (const k of d.from.keys()) nodes.get(k).node.classList.add('dragging'); }
    if (d.kind === 'zoom') board.classList.add('zooming');
    if (d.kind !== 'pan' && d.kind !== 'zoom') $('#tools').hidden = true;
  }
  if (d.kind === 'zoom') { zoomAt(d.x, d.y, S.view.z * Math.exp((d.last - e.clientY) * 0.008)); d.last = e.clientY; }
  if (d.kind === 'pan') { S.view = { ...d.view, x: d.view.x + dx, y: d.view.y + dy }; applyView(); }
  if (d.kind === 'marquee') {
    d.box = { x: Math.min(d.x, e.clientX), y: Math.min(d.y, e.clientY), w: Math.abs(dx), h: Math.abs(dy) };
    const m = $('#marquee');
    m.hidden = false;
    Object.assign(m.style, { left: d.box.x + 'px', top: d.box.y + 'px', width: d.box.w + 'px', height: d.box.h + 'px' });
  }
  if (d.kind === 'resize') {
    const row = rowOf(d.key);
    row.w = Math.max(120, Math.min(1200, snap(d.from.get(d.key).w + dx / S.view.z)));
    nodes.get(d.key).node.style.width = row.w + 'px';
  }
  if (d.kind === 'move') {
    for (const [k, p] of d.from) {
      const row = rowOf(k), { node } = nodes.get(k);
      row.x = snap(p.x + dx / S.view.z); row.y = snap(p.y + dy / S.view.z);
      node.style.left = row.x + 'px'; node.style.top = row.y + 'px';
    }
    renderLines();
    const id = d.from.size === 1 && d.key.startsWith('scene') ? Number(d.key.split(':')[1]) : null;
    // Its own two lines move with the card and are no target.
    d.gap = id && gapAt(rowOf(d.key), gaps.filter((g) => g.after !== id && g.before !== id));
    if (d.gap) $('#lines').children[gaps.indexOf(d.gap)].classList.add('target');
  }
});

function endDrag(e) {
  const d = S.drag;
  if (!d || e.pointerId !== d.id) return;
  S.drag = null;
  board.classList.remove('panning', 'zooming');
  $('#marquee').hidden = true;
  for (const { node } of nodes.values()) node.classList.remove('dragging');
  if (e.type === 'pointercancel') return void refresh();
  if (!d.moved) return click(d, e);
  if (d.kind === 'marquee') {
    const a = toWorld(d.box.x, d.box.y), w = d.box.w / S.view.z, h = d.box.h / S.view.z;
    const inside = all().filter((i) => { const b = boxOf(i.key); return b.x < a.x + w && a.x < b.x + b.w && b.y < a.y + h && a.y < b.y + b.h; });
    return select([...S.sel, ...inside.map((i) => i.key)]);
  }
  if (d.kind === 'resize') {
    const row = rowOf(d.key);
    return change([['idea_update', { id: row.id, w: d.from.get(d.key).w }]], () => api('idea_update', { id: row.id, w: row.w }));
  }
  if (d.kind === 'move') return d.gap ? reorder(rowOf(d.key), d.gap.after, d.from.get(d.key)) : saveMove(d.from);
}
board.addEventListener('pointerup', endDrag);
board.addEventListener('pointercancel', endDrag);

function click(d, e) {
  render(); // catch up with anything that arrived while the button was down
  if (d.kind === 'pan') return select([]);
  if (d.kind !== 'move' || e.shiftKey) return;
  if (S.sel.size > 1) return select([d.key]);
  // The first click selects a card, the next one on its words edits them.
  const field = d.was && d.target.closest('[data-edit]');
  if (field) edit(d.key, field.dataset.edit);
}
board.addEventListener('dblclick', (e) => {
  if (e.target.closest('button, textarea, input')) return;
  const node = e.target.closest('.item');
  if (!node) return addNote(toWorld(e.clientX, e.clientY));
  if (!e.target.closest('[data-edit]') && node.dataset.key.startsWith('scene')) setPanel('scene');
});

board.addEventListener('wheel', (e) => {
  e.preventDefault();
  cancelAnimationFrame(glide);
  const unit = e.deltaMode === 1 ? 16 : 1;
  // Trackpad pinch arrives as ctrl+wheel with small steps, a mouse wheel in big ones.
  if (e.ctrlKey || e.metaKey || S.drag?.kind === 'zoom') return zoomAt(e.clientX, e.clientY, S.view.z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * unit)) * 0.008));
  S.view = { ...S.view, x: S.view.x - e.deltaX * unit, y: S.view.y - e.deltaY * unit };
  applyView();
}, { passive: false });
// WebKit (the macOS app window, Safari) reports a pinch as gesture events instead.
let pinch = 1;
board.addEventListener('gesturestart', (e) => { e.preventDefault(); pinch = S.view.z; if (S.drag) endDrag({ type: 'pointercancel', pointerId: S.drag.id }); });
board.addEventListener('gesturechange', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, pinch * e.scale); });

// ---------- board changes ----------
function saveMove(from) {
  const at = (k, p) => ({ type: k.split(':')[0], id: Number(k.split(':')[1]), x: p.x, y: p.y });
  const arrange = (items) => ['board_arrange', { project_id: S.pid, items }];
  const items = [...from.keys()].map((k) => at(k, rowOf(k)));
  let back = [...from].map(([k, p]) => at(k, p));
  if (S.p.board === 'auto' && items.some((i) => i.type === 'scene')) {
    // The server fixes every other card where it is. Undo gives the scenes back to their rows.
    back = all().map((i) => at(i.key, i.type === 'scene' ? { x: null, y: null } : from.get(i.key) || i.row));
  }
  return change([arrange(back)], () => api(...arrange(items)));
}

// Change the play order. On a hand-arranged board the card goes next to its new neighbour.
function reorder(s, afterId, at = s) {
  const list = scenes(), i = list.findIndex((x) => x.id === s.id);
  const rest = list.filter((x) => x.id !== s.id);
  const j = rest.findIndex((x) => x.id === afterId); // -1 puts it first
  const [prev, next] = [rest[j], rest[j + 1]];
  const part = prev && next && prev.part !== next.part ? s.part : (prev || next || s).part;
  const free = S.p.board === 'free';
  const back = { id: s.id, part: s.part, ...(free && { x: at.x, y: at.y }) };
  return change([['scene_move', { id: s.id, after_id: list[i - 1]?.id ?? null }], ['scene_update', back]], async () => {
    await api('scene_move', { id: s.id, after_id: afterId });
    await api('scene_update', { id: s.id, part, ...(free && { x: null, y: null }) });
  }).then(() => reveal(keyOf('scene', s)));
}

async function addScene(afterId) {
  const after = scenes().find((s) => s.id === afterId) || onlyScene() || scenes().at(-1);
  const s = await run(() => api('scene_add', { project_id: S.pid, dur: 5, part: after?.part || '', after_id: after?.id }));
  if (!s) return;
  const key = keyOf('scene', s);
  S.undo.push(() => removeCard(key));
  select([key]); reveal(key, READ); edit(key, 'description');
}
async function addNote(at, fields = {}) {
  const p = at || centre();
  const i = await run(() => api('idea_add', { project_id: S.pid, x: snap(p.x - (at ? 0 : 110)), y: snap(p.y - (at ? 0 : 40)), ...fields }));
  if (!i) return;
  S.undo.push(() => removeCard(keyOf('idea', i)));
  select([keyOf('idea', i)]);
  if (!i.media_id) edit(keyOf('idea', i), 'body');
}
async function notesToScenes(list) {
  const made = await run(async () => {
    const ids = [];
    let after = scenes().at(-1);
    for (const n of list) {
      after = await api('scene_add', { project_id: S.pid, description: n.body, media_id: n.media_id, part: after?.part || '', after_id: after?.id });
      await api('idea_delete', { id: n.id });
      ids.push(keyOf('scene', after));
    }
    S.undo = [];
    return ids;
  });
  if (made) { select(made); reveal(made[0]); }
}
// Undoing an added card asks first, because words may have been written on it since.
function removeCard(key) {
  if (rowOf(key)) { select([key]); removeSelected(); }
}
async function removeSelected() {
  const items = picked();
  if (!items.length) return;
  const what = items.length > 1 ? `${items.length} cards` : items[0].type === 'scene' ? `scene ${items[0].row.number}` : 'this note';
  if (!await ask({ title: `Delete ${what}?`, text: 'Its words, comments and picture are removed. This cannot be undone.', ok: 'Delete', danger: true })) return;
  run(async () => { for (const i of items) await api(`${i.type}_delete`, { id: i.row.id }); });
  S.undo = []; // older steps may name a card that is gone
}

// Edit words where they are. Leaving the field saves, Escape does not.
function edit(key, field) {
  const row = rowOf(key), node = nodes.get(key)?.node, box = node?.querySelector(`[data-edit="${field}"]`);
  if (!box) return;
  const type = key.split(':')[0];
  const value = field === 'section' ? sectionTitle(row.part) : row[field] ?? '';
  const numeric = field === 'dur' || field === 'number';
  const input = numeric
    ? el('input', { type: 'number', value, step: field === 'dur' ? 'any' : 1, min: field === 'dur' ? 0 : 1, 'aria-label': field === 'dur' ? 'Seconds' : 'Place in the play order' })
    : field === 'section' ? el('input', { value, 'aria-label': 'Section' }) : el('textarea', { value, rows: 1, placeholder: box.classList.contains('none') ? box.textContent : '', 'aria-label': box.className });
  const cs = getComputedStyle(box);
  if (!numeric) Object.assign(input.style, { fontSize: cs.fontSize, fontWeight: cs.fontWeight, lineHeight: cs.lineHeight });
  if (field === 'number') Object.assign(input.style, { left: 0, top: 0 });
  if (field === 'dur') Object.assign(input.style, { right: 0, bottom: 0 });
  const grow = () => { if (input.tagName === 'TEXTAREA') { input.style.height = 'auto'; input.style.height = input.scrollHeight + 'px'; } };
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const text = input.value.trim(), ok = input.validity.valid;
    input.replaceWith(box);
    node.classList.remove('editing');
    if (!save || text === String(value)) return void render(); // show what changed elsewhere meanwhile
    if (numeric && (!text || !ok)) { toast(field === 'dur' ? 'Enter a length in seconds' : 'Enter a scene number', true); return void render(); }
    if (field === 'number') {
      const rest = scenes().filter((s) => s.id !== row.id), n = Math.min(Number(text), rest.length + 1);
      return void (n !== row.number && reorder(row, rest[n - 2]?.id ?? null));
    }
    if (field === 'section') {
      const p = S.p.parts.find((x) => x.key === row.part);
      return void (p && text && change([['part_update', { id: p.id, title: value }]], () => api('part_update', { id: p.id, title: text })));
    }
    const v = numeric ? Number(text) : input.value.trim();
    if (field === 'body' && !v && !row.media_id && !value) return void run(() => api('idea_delete', { id: row.id })); // an empty new note
    change([[`${type}_update`, { id: row.id, [field]: value }]], () => api(`${type}_update`, { id: row.id, [field]: v }));
  };
  input.addEventListener('input', grow);
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return; // Enter and Escape belong to the Korean input method here
    if (e.key === 'Escape') { finish(false); node.focus({ preventScroll: true }); }
    if (e.key === 'Enter' && (input.tagName === 'INPUT' || e.metaKey || e.ctrlKey)) { finish(true); node.focus({ preventScroll: true }); }
    const next = { description: 'narration', narration: 'description' }[field];
    if (e.key === 'Tab' && next) { e.preventDefault(); finish(true); edit(key, next); }
  });
  box.replaceWith(input);
  node.classList.add('editing');
  input.focus({ preventScroll: true });
  if (numeric) input.select(); else input.setSelectionRange?.(input.value.length, input.value.length);
  grow();
}

// ---------- pictures ----------
function pickImage(then) {
  const f = $('#file-pick');
  f.value = '';
  f.onchange = () => f.files[0] && run(async () => then(await upload(f.files[0])));
  f.click();
}
const setImage = (key, media_id) => api(`${key.split(':')[0]}_update`, { id: Number(key.split(':')[1]), media_id });
const images = (list) => [...(list || [])].filter((f) => f.type.startsWith('image/'));

const dropTarget = (e) => e.target.closest?.('.card, .note, .cell');
document.addEventListener('dragover', (e) => {
  e.preventDefault(); // a miss must not navigate to the file
  document.querySelectorAll('.drop').forEach((n) => { n.classList.remove('drop'); });
  dropTarget(e)?.classList.add('drop');
});
document.addEventListener('drop', (e) => {
  e.preventDefault();
  document.querySelectorAll('.drop').forEach((n) => { n.classList.remove('drop'); });
  const files = images(e.dataTransfer.files);
  if (!files.length || !S.p) return;
  if (S.page === 'sheets') {
    const cell = e.target.closest?.('.cell');
    return cell ? run(async () => setCell(cell, await upload(files[0]))) : toast('Drop the picture on one of the boxes');
  }
  if (!board.contains(e.target)) return;
  const node = dropTarget(e), at = toWorld(e.clientX, e.clientY);
  if (node && files.length === 1) return run(async () => setImage(node.dataset.key, await upload(files[0])));
  run(async () => { for (const [i, f] of files.entries()) await api('idea_add', { project_id: S.pid, media_id: await upload(f), w: CARD.w, x: snap(at.x + (i % 4) * 360), y: snap(at.y + Math.floor(i / 4) * 260) }); });
});
document.addEventListener('paste', (e) => {
  const [file] = images(e.clipboardData?.files);
  if (!file || !S.p) return;
  e.preventDefault();
  if (S.page === 'sheets') {
    const cell = document.querySelector('.cell:hover') || e.target.closest?.('.cell');
    return cell ? run(async () => setCell(cell, await upload(file))) : toast('Point at a box, then paste');
  }
  const frame = e.target.closest?.('.keyframe'), one = S.sel.size === 1 && [...S.sel][0];
  if (frame) run(async () => api('keyframe_update', { id: Number(frame.dataset.id), media_id: await upload(file) }));
  else if (one) run(async () => setImage(one, await upload(file)));
  else run(async () => addNote(null, { media_id: await upload(file), w: CARD.w }));
});

// ---------- side panel ----------
let stalePanel = false;
// Redrawing between press and release would remove the button being pressed, and its click with it.
let pressed = false;
const catchUp = () => setTimeout(() => {
  if (pressed) return;
  if (stalePanel && !typing($('#panel'))) renderPanel();
  if (staleSheets && !typing($('#sheets'))) renderSheets();
}, 0);
document.addEventListener('focusout', catchUp);
document.addEventListener('pointerdown', () => { pressed = true; }, true);
for (const up of ['pointerup', 'pointercancel']) document.addEventListener(up, () => { pressed = false; catchUp(); }, true);
function setPanel(name) {
  S.panel = name;
  renderPanel();
  if (name) { renderSelection(); if (onlyScene()) reveal(keyOf('scene', onlyScene())); }
}
function renderPanel() {
  stalePanel = false;
  const p = $('#panel'), top = p.scrollTop, view = PANELS[S.panel];
  p.hidden = !view || (!S.p && S.panel !== 'agent' && S.panel !== 'storage');
  if (p.hidden) return;
  p.replaceChildren(...view().flat(5).filter((k) => k != null && k !== false && k !== ''));
  p.scrollTop = p.dataset.view === S.panel ? top : 0;
  p.dataset.view = S.panel;
}
const head = (title) => el('div', { class: 'panel-head' }, el('h3', {}, title), iconBtn('close', 'Close', () => setPanel(null)));
function group(key, title, preview, ...kids) {
  return el('details', { class: 'group', open: recall('open.' + key) === '1', ontoggle: (e) => remember('open.' + key, e.target.open ? '1' : '0') },
    el('summary', {}, title, preview && el('span', { class: 'muted' }, preview)), el('div', { class: 'stack' }, kids));
}
function field(label, row, op, key, kind = 'text', extra = {}) {
  let input;
  const v = row[key], write = (val) => saveLater(op, row, key, val);
  if (kind === 'textarea') input = el('textarea', { value: v ?? '', rows: 2, placeholder: extra.placeholder, oninput: (e) => write(e.target.value) });
  else if (kind === 'lines') input = el('textarea', { value: (v || []).join('\n'), rows: 2, placeholder: 'One per line', oninput: (e) => write(e.target.value.split('\n').filter((x) => x.trim())) });
  else if (kind === 'select') input = el('select', { onchange: (e) => run(() => api(op, { id: row.id, [key]: e.target.value })) }, extra.options.map(([o, name]) => el('option', { value: o, selected: o === v }, name)));
  else if (kind === 'number') input = el('input', { type: 'number', value: v ?? '', oninput: (e) => write(e.target.value === '' ? null : Number(e.target.value)) });
  else input = el('input', { value: v ?? '', list: extra.list, placeholder: extra.placeholder, oninput: (e) => write(e.target.value) });
  return el('label', { class: 'f' }, label, input);
}
// Fields agents fill for production. They appear only when they hold something, so nothing is hidden and nothing is empty.
const filled = (row, op, list) => list.filter(([k]) => row[k] != null && String(row[k]).trim() && String(row[k]) !== 'none')
  .map(([k, label, kind]) => (k === 'beats' ? beatsEditor(row) : field(label, row, op, k, kind || 'textarea')));

const STATUSES = [['todo', 'To draw'], ['sketched', 'Sketched'], ['changes', 'Needs changes'], ['approved', 'Approved'], ['recorded', 'Recorded'], ['done', 'Done']];

function scenePanel() {
  const s = onlyScene();
  if (!s) return [];
  const op = 'scene_update';
  const more = filled(s, op, [['source', 'Source', 'text'], ['move_note', 'Move note', 'text'], ['intent', 'Intent'], ['voice', 'Voice', 'text'], ['adr_reason', 'Why the voice is recorded later'], ['sketch', 'Sketch prompt'], ['record', 'How to record'], ['ai_prompt', 'Video prompt'], ['beats', 'Beats']]);
  $('#dl-section').replaceChildren(...S.p.parts.map((x) => el('option', {}, x.title || x.key)));
  return [head(`Scene ${s.number}`),
    s.media_id && imageBox(s, op),
    commentThread(s.id),
    el('div', { class: 'f' }, 'Sheets in this scene', sheetChips(s)),
    el('div', { class: 'stack' },
      el('div', { class: 'pair' }, field('Shot', s, op, 'shot', 'text', { list: 'dl-shot' }), field('Camera move', s, op, 'move', 'text', { list: 'dl-move' })),
      field('Text on screen', s, op, 'overlay'),
      field('Sound effects', s, op, 'sfx', 'lines'),
      el('div', { class: 'pair' },
        el('label', { class: 'f' }, 'Section', el('input', { value: s.part ? sectionTitle(s.part) : '', list: 'dl-section', onchange: (e) => setSection(s, e.target.value.trim()) })),
        field('Status', s, op, 'status', 'select', { options: STATUSES }))),
    group('music', 'Music', musicHere(s).map((m) => m.title || m.mood || m.key).join(', '), musicHere(s).map(musicEditor),
      btn('Add music from here', () => run(() => api('music_add', { project_id: S.pid, type: 'bgm', key: `bgm${S.p.music.length + 1}`, from_scene: s.number, to_scene: scenes().length })))),
    group('keyframes', 'Keyframes', (s.keyframes || []).map((f) => `${f.at}s`).join(', '), addKeyframeForm(s, s.keyframes || []), s.keyframes?.length > 0 && keyframePicker(s, s.keyframes)),
    more.length > 0 && group('more', 'Production notes', String(more.length), more)];
}
const musicHere = (s) => S.p.music.filter((m) => (m.from_scene ?? 1) <= s.number && s.number <= (m.to_scene ?? m.from_scene ?? 1));
function musicEditor(m) {
  const op = 'music_update';
  return el('div', { class: 'stack' },
    el('div', { class: 'row' }, el('b', { class: 'spacer' }, m.type === 'sfx' ? 'Sound effect' : 'Music'), m.url && el('a', { class: 'btn', href: m.url, target: '_blank', rel: 'noopener' }, 'Listen'),
      iconBtn('trash', 'Delete music', async () => await ask({ title: `Delete ${m.title || m.key}?`, ok: 'Delete', danger: true }) && run(() => api('music_delete', { id: m.id })), 'danger')),
    field('Track', m, op, 'title'), field('Link', m, op, 'url'),
    el('div', { class: 'pair three' }, field('Mood', m, op, 'mood'), field('From scene', m, op, 'from_scene', 'number'), field('To scene', m, op, 'to_scene', 'number')),
    filled(m, op, [['genre', 'Genre', 'text'], ['bpm', 'BPM', 'number'], ['instruments', 'Instruments', 'text'], ['energy', 'Energy'], ['search_keywords', 'Search words'], ['generation_prompt', 'Generation prompt'], ['note', 'Note']]));
}
function setSection(s, title) {
  run(async () => {
    let part = S.p.parts.find((x) => (x.title || x.key) === title);
    if (title && !part) {
      let n = S.p.parts.length + 1;
      while (S.p.parts.some((x) => x.key === `part${n}`)) n += 1;
      part = await api('part_add', { project_id: S.pid, key: `part${n}`, title });
    }
    await api('scene_update', { id: s.id, part: part?.key || '' });
  });
}

function imageBox(row, op) {
  const info = S.p.media.find((m) => m.id === row.media_id);
  return el('div', { class: 'stack' },
    el('div', { class: 'picture-box' }, !row.media_id ? 'No picture' : op === 'scene_update' ? pinBox(row) : el('img', { src: `/media/${row.media_id}`, alt: 'Attached picture' })),
    el('div', { class: 'row' }, op !== 'scene_update' && btn(row.media_id ? 'Replace' : 'Add picture', () => pickImage((id) => api(op, { id: row.id, media_id: id }))),
      row.media_id && btn('Remove picture', () => run(() => api(op, { id: row.id, media_id: null })), 'danger'),
      el('span', { class: 'spacer' }), info && el('span', { class: 'muted', title: info.name }, fmtBytes(info.bytes))));
}

// ---------- comments ----------
// Pinned comments of a scene, numbered in order. Resolved ones keep their number so replies still match.
const pinned = (sceneId) => S.p.comments.filter((c) => c.scene_id === sceneId && c.x != null && c.y != null);
const pinNo = (c) => (c.x == null || c.y == null ? 0 : pinned(c.scene_id).indexOf(c) + 1);

// The picture fills the box width, so click fractions are fractions of the picture itself.
function pinBox(row) {
  const dot = (x, y, label, cls) => el('span', { class: 'pin ' + cls, style: `left:${x * 100}%;top:${y * 100}%` }, label);
  const img = el('img', { src: `/media/${row.media_id}`, alt: 'Scene picture. Click a spot to comment on it.', title: 'Click a spot to comment on it', onclick: (e) => {
    const r = img.getBoundingClientRect(), f = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
    S.pin = { scene: row.id, x: f((e.clientX - r.left) / r.width), y: f((e.clientY - r.top) / r.height) };
    const draft = $('#comment-box')?.value;
    renderPanel();
    const box = $('#comment-box');
    if (draft) box.value = draft;
    box.focus();
  } });
  return el('div', { class: 'pinbox' }, img, pinned(row.id).map((c, i) => dot(c.x, c.y, i + 1, c.resolved ? 'resolved' : '')),
    S.pin?.scene === row.id && dot(S.pin.x, S.pin.y, '+', 'new'));
}
function commentNode(c, jump) {
  const s = c.scene_id && scenes().find((x) => x.id === c.scene_id);
  return el('div', { class: 'comment' + (c.resolved ? ' resolved' : '') },
    el('div', { class: 'who' }, el('b', {}, c.author || 'me'), pinNo(c) > 0 && el('span', {}, `pin ${pinNo(c)}`),
      jump && s && el('button', { class: 'go', onclick: () => { select([keyOf('scene', s)]); setPanel('scene'); } }, `Scene ${s.number}`), el('span', { class: 'spacer' }),
      btn(c.resolved ? 'Reopen' : 'Resolve', () => run(() => api('comment_update', { id: c.id, resolved: c.resolved ? 0 : 1 }))),
      iconBtn('trash', 'Delete comment', async () => await ask({ title: 'Delete this comment?', ok: 'Delete', danger: true }) && run(() => api('comment_delete', { id: c.id })))),
    el('div', { class: 'body' }, c.body));
}
function commentThread(sceneId) {
  const list = S.p.comments.filter((c) => (c.scene_id ?? null) === sceneId), done = list.filter((c) => c.resolved);
  const pin = sceneId && S.pin?.scene === sceneId ? S.pin : null;
  const box = el('textarea', { class: 'field', id: 'comment-box', rows: 2, 'aria-label': 'Comment', placeholder: pin ? 'What about this spot?' : sceneId ? 'Ask for a change in this scene' : 'Ask for a change in the whole board' });
  const post = () => box.value.trim() && run(async () => {
    await api('comment_add', { project_id: S.pid, scene_id: sceneId, author: 'me', body: box.value.trim(), x: pin?.x ?? null, y: pin?.y ?? null });
    S.pin = null;
    box.blur(); // the panel keeps its elements while a field has focus
  });
  return el('div', { class: 'stack' }, list.filter((c) => !c.resolved || S.resolved).map((c) => commentNode(c, false)), box,
    el('div', { class: 'row' }, done.length > 0 && sceneId && btn(S.resolved ? 'Hide resolved' : `Show ${done.length} resolved`, () => { S.resolved = !S.resolved; renderPanel(); }), el('span', { class: 'spacer' }),
      pin && btn('Remove pin', () => { S.pin = null; renderPanel(); }), btn('Comment', post, 'primary')));
}
function commentsPanel() {
  const done = S.p.comments.filter((c) => c.resolved).length;
  const list = S.p.comments.filter((c) => (S.resolved || !c.resolved) && c.scene_id != null).reverse();
  return [head('Comments'), el('p', { class: 'muted' }, 'Agents read open comments as requests, make the change and resolve them.'),
    commentThread(null), list.map((c) => commentNode(c, true)),
    done > 0 && btn(S.resolved ? 'Hide resolved' : `Show ${done} resolved`, () => { S.resolved = !S.resolved; renderPanel(); })];
}

// ---------- keyframes ----------
function beatsEditor(s) {
  const beats = (s.beats || []).map((b) => [...b]);
  const save = () => saveLater('scene_update', s, 'beats', beats.filter((b) => b.some((x) => x.trim())));
  return el('div', { class: 'f' }, 'Beats', beats.map((b, i) => el('div', { class: 'beat' },
    [0, 1, 2].map((j) => el('input', { value: b[j] || '', 'aria-label': ['Time', 'Screen', 'Caption or sound'][j], oninput: (e) => { b[j] = e.target.value; save(); } })),
    iconBtn('close', 'Remove beat', () => { beats.splice(i, 1); run(() => api('scene_update', { id: s.id, beats })); }))));
}
const duplicateTime = (scene, at) => (scene.keyframes?.some((f) => f.at === at) ? 'There is already a keyframe here.' : '');
function numberInput(row, op, key, min, max) {
  return el('input', { type: 'number', min, max, step: 'any', required: true, value: row[key], onchange: (e) => {
    if (!e.target.validity.valid) { toast(e.target.validationMessage, true); e.target.value = row[key]; return; }
    run(() => api(op, { id: row.id, [key]: e.target.valueAsNumber }));
  } });
}
function keyframeEditor(scene, frame) {
  const op = 'keyframe_update';
  const number = (label, key, min, max) => el('label', { class: 'f' }, label, numberInput(frame, op, key, min, max));
  return [
    el('div', { class: 'pair' }, number('Time (seconds)', 'at', 0, scene.dur), field('To the next', frame, op, 'easing', 'select', { options: [['linear', 'Even'], ['ease-in-out', 'Smooth'], ['hold', 'Cut']] })),
    el('div', { class: 'pair three' }, number('Zoom', 'zoom', 1, 20), number('Focus X (0–1)', 'x', 0, 1), number('Focus Y (0–1)', 'y', 0, 1)),
    field('What happens', frame, op, 'visual', 'textarea'), field('Text on screen', frame, op, 'caption'), field('Sound', frame, op, 'sfx'),
    field('Picture prompt', frame, op, 'prompt', 'textarea'), imageBox(frame, op)];
}
function addKeyframeForm(scene, frames) {
  const next = frames.length ? (frames.at(-1).at < scene.dur ? scene.dur : '') : 0;
  const at = el('input', { type: 'number', step: 'any', min: 0, max: scene.dur, required: true, value: next, oninput: () => at.setCustomValidity(duplicateTime(scene, at.valueAsNumber)) });
  return el('form', { class: 'row', onsubmit: (e) => {
    e.preventDefault();
    at.blur();
    run(async () => { S.keyframeId = (await api('keyframe_add', { scene_id: scene.id, at: at.valueAsNumber })).id; });
  } }, el('label', { class: 'f spacer' }, `New keyframe (0–${scene.dur}s)`, at), el('button', { class: 'btn', style: 'align-self:end' }, 'Add'));
}
function keyframePicker(scene, frames) {
  const frame = frames.find((f) => f.id === S.keyframeId) || frames[0];
  const n = el('div', { class: 'keyframe stack' },
    el('div', { class: 'row' }, el('select', { class: 'field', 'aria-label': 'Keyframe', onchange: (e) => { S.keyframeId = Number(e.target.value); e.target.blur(); renderPanel(); } },
      frames.map((f) => el('option', { value: f.id, selected: f === frame }, `${f.at}s ${f.visual || f.caption || `${f.zoom}×`}`))),
    iconBtn('trash', 'Delete keyframe', async () => await ask({ title: `Delete the keyframe at ${frame.at}s?`, ok: 'Delete', danger: true }) && run(() => api('keyframe_delete', { id: frame.id })), 'danger')),
    keyframeEditor(scene, frame));
  n.dataset.id = frame.id;
  return n;
}

// ---------- project, storage and agent panels ----------
function projectPanel() {
  const p = S.p, op = 'project_update';
  const more = filled(p, op, [['genre', 'Genre', 'text'], ['intent', 'Intent'], ['source_summary', 'Source summary'], ['motion_style', 'Motion style'], ['answer_scene', 'Answer scene', 'number']]);
  if (p.production?.length) more.push(field('Production rules', p, op, 'production', 'lines'));
  if (p.reaction?.text) more.push(el('label', { class: 'f' }, `Reaction${p.reaction.scene ? ` (scene ${p.reaction.scene})` : ''}`, el('textarea', { rows: 2, value: p.reaction.text, oninput: (e) => saveLater(op, p, 'reaction', { ...p.reaction, text: e.target.value }) })));
  return [head('About this video'),
    el('div', { class: 'stack' }, field('Title', p, op, 'title'), field('Message', p, op, 'message', 'textarea', { placeholder: 'The one thing viewers should take away' }), field('Audience', p, op, 'audience'),
      field('Frame', p, op, 'aspect', 'select', { options: [['16:9', 'Wide 16:9'], ['9:16', 'Vertical 9:16 (Shorts)']] }),
      field('Status', p, op, 'status', 'select', { options: ['draft', 'ready', 'recording', 'editing', 'published'].map((x) => [x, x[0].toUpperCase() + x.slice(1)]) })),
    more.length > 0 && group('p-more', 'Production notes', String(more.length), more)];
}

let agent = null, storage = null;
async function openAgent() { agent = await (await fetch('/api/agent')).json(); setPanel('agent'); }
function agentPanel() {
  if (!agent) { openAgent(); return [head('Connect AI')]; }
  const state = (good, name, text) => el('div', { class: 'state ' + (good ? 'good' : 'bad') }, el('b', {}, name), el('span', {}, text));
  const copyable = (text) => el('div', { class: 'stack' }, el('code', { class: 'code' }, text), el('div', { class: 'row end' }, btn('Copy', () => copyText(text))));
  const ready = agent.skills.every((s) => s.installed);
  return [head('Connect AI'),
    el('p', {}, 'Agents edit this board with the akbun-storyboard command. Their changes appear here as they work.'),
    el('div', { class: 'stack' },
      agent.cli_ready ? state(true, 'Command ready', agent.cli) : state(false, 'Command missing', `Open akbun-storyboard from the Applications folder once and it is set up at ${agent.cli}.`),
      agent.other_copies.map((c) => state(false, 'Another copy', `${c} may be used instead of this version. Delete it.`)),
      agent.skills.map((s) => state(s.installed, s.installed ? 'Skill installed' : 'Skill missing', s.path)),
      agent.skills.length > 0 && !ready && el('div', {}, btn('Install skill', async () => { try { agent = await send('/api/agent/skill'); toast('Skill installed'); } catch (e) { toast(e.message, true); } renderPanel(); }, 'primary'))),
    el('div', { class: 'stack' }, el('h3', {}, 'Then ask'), copyable(S.p ? `Read "${S.p.title}" in akbun-storyboard and act on my open comments.` : 'Draft a one minute storyboard about … in akbun-storyboard.')),
    group('mcp', 'Agents without a shell (MCP)', '', el('span', { class: 'muted' }, 'Claude Desktop, Gemini and other apps read this from their MCP settings.'),
      copyable(JSON.stringify({ mcpServers: { 'akbun-storyboard': { command: agent.cli, args: ['mcp'] } } }, null, 2)))];
}

async function openStorage() {
  const [set, use] = await Promise.all([api('settings_get'), api('storage_info')]);
  storage = { ...set, ...use };
  setPanel('storage');
}
function storagePanel() {
  if (!storage) { openStorage(); return [head('Storage')]; }
  const s = storage;
  const input = el('input', { value: s.media_root });
  const move = async (v) => { try { await api('settings_update', { media_root: v }); toast('Picture folder moved'); } catch (e) { toast(e.message, true); } openStorage(); };
  const line = (a, b) => el('div', { class: 'row' }, el('span', { class: 'spacer' }, a), el('span', { class: 'muted' }, b));
  return [head('Storage'),
    el('div', { class: 'stack' }, line('Words', fmtBytes(s.db_bytes)), line(count(s.media_count, 'picture'), fmtBytes(s.media_bytes)), s.projects.map((p) => line(p.title || 'Untitled', fmtBytes(p.media_bytes))),
      s.unused_count > 0 && line(`${s.unused_count} unused`, fmtBytes(s.unused_bytes)), s.unused_count > 0 && btn('Delete unused', async () => { const r = await api('media_gc'); toast(`Freed ${fmtBytes(r.freed_bytes)}`); openStorage(); })),
    el('div', { class: 'stack' }, el('label', { class: 'f' }, 'Picture folder', input),
      el('div', { class: 'row end' }, s.media_root !== s.default_media_root && btn('Use default', () => move('')), btn('Move pictures', () => move(input.value), 'primary'))),
    el('p', { class: 'muted', style: 'overflow-wrap:anywhere' }, `Data folder: ${s.data_dir}`)];
}
const PANELS = { scene: scenePanel, comments: commentsPanel, project: projectPanel, agent: agentPanel, storage: storagePanel };

// ---------- sheets ----------
const TYPES = [['character', 'Characters', 'character'], ['prop', 'Props', 'prop'], ['place', 'Places', 'place'], ['effect', 'Effects', 'effect']];
const sheets = () => S.p?.sheets || [];
const sheetName = (s) => s.name || `Unnamed ${s.type}`;
const drawn = (s) => s.cells.filter((c) => c.media_id);
const setCell = (node, media_id) => api('cell_update', { id: Number(node.dataset.id), media_id });

function setPage(page) {
  S.page = page;
  remember('page', page);
  document.body.dataset.page = page;
  for (const p of ['board', 'sheets']) $('#page-' + p).toggleAttribute('aria-current', p === page);
  if (page === 'sheets' && ['scene', 'comments'].includes(S.panel)) setPanel(null);
  if (typing()) document.activeElement.blur();
  renderSheets();
  applyView();
}
const openSheet = (id) => { S.sheet = id; setPage('sheets'); $('#sheet').scrollTop = 0; };

let staleSheets = false;
function renderSheets() {
  if (S.page !== 'sheets' || !S.p) return;
  staleSheets = pressed || typing($('#sheets'));
  if (staleSheets) return;
  const s = sheets().find((x) => x.id === S.sheet) || sheets()[0];
  S.sheet = s?.id ?? null;
  // Keep the elements of pictures already on screen, so an edit does not make them blink.
  const old = new Map([...document.querySelectorAll('#sheet img')].map((i) => [i.getAttribute('src'), i]));
  $('#sheet-list').replaceChildren(...TYPES.flatMap(([type, title, one]) => [
    el('div', { class: 'head' }, el('span', {}, title), iconBtn('plus', `Add a ${one}`.replace('a e', 'an e'), () => addSheet(type))),
    ...sheets().filter((x) => x.type === type).map((x) => {
      const n = drawn(x), b = el('button', { type: 'button', class: 'entry', onclick: () => { S.sheet = x.id; renderSheets(); $('#sheet').scrollTop = 0; } },
        n[0] ? el('img', { class: 'thumb', src: `/media/${n[0].media_id}`, alt: '' }) : el('span', { class: 'thumb' }), el('span', { class: 'name' }, sheetName(x)),
        x.status === 'approved' && el('span', { class: 'approved', title: 'Approved' }, icon(ICON.check)), x.status === 'changes' && el('span', { class: 'changes', title: 'Needs changes' }, icon(ICON.redo)),
        el('span', { class: 'muted', title: `${n.length} of ${x.cells.length} pictures drawn` }, `${n.length}/${x.cells.length}`));
      if (x === s) b.setAttribute('aria-current', 'true');
      return b;
    })]));
  const top = $('#sheet').scrollTop;
  $('#sheet').replaceChildren(...(s ? sheetView(s, old) : [el('div', { class: 'none-yet' }, el('h2', {}, 'Keep every scene looking the same'),
    el('p', { class: 'muted' }, 'An image model redraws a character a little differently each time. A sheet holds the pictures and the words it should copy, and shows what is still missing.'),
    el('div', { class: 'row' }, btn('Add a character', () => addSheet('character'), 'primary'), btn('Connect AI', () => setPanel('agent'))))]));
  $('#sheet').scrollTop = top;
}

function sheetView(s, old) {
  const op = 'sheet_update', missing = s.cells.length - drawn(s).length;
  const sections = [...new Set(s.cells.map((c) => c.section))];
  const title = el('input', { class: 'title', id: 'sheet-name', value: s.name, placeholder: 'Name', 'aria-label': 'Name', oninput: (e) => saveLater(op, s, 'name', e.target.value) });
  const status = el('select', { 'aria-label': 'Status', onchange: (e) => { const v = e.target.value; e.target.blur(); change([[op, { id: s.id, status: s.status }]], () => api(op, { id: s.id, status: v })); } },
    [['draft', 'Draft'], ['changes', 'Needs changes'], ['approved', 'Approved']].map(([v, name]) => el('option', { value: v, selected: v === s.status }, name)));
  return [
    el('div', { class: 'top' }, title, missing > 0 && el('span', { class: 'muted' }, `${count(missing, 'picture')} missing`), status, iconBtn('trash', 'Delete this sheet', () => removeSheet(s), 'danger')),
    el('div', { class: 'texts' },
      field('Fixed look, added to every prompt', s, op, 'look', 'textarea', { placeholder: 'Black beanie, red vest over white sleeves, blue poles' }),
      field('Never', s, op, 'avoid', 'textarea', { placeholder: 'No logos, no mask' }), field('Note', s, op, 'note', 'textarea')),
    el('h3', {}, 'Scenes'), sceneChips(s),
    ...(sections.length ? sections : ['']).flatMap((name) => [el('h3', {}, name || 'Pictures'),
      el('div', { class: 'cells' }, s.cells.filter((c) => c.section === name).map((c) => cellNode(c, old)),
        el('div', { class: 'cell' }, el('button', { type: 'button', class: 'shot add', onclick: () => addCell(s, name) }, icon(ICON.plus), el('span', { class: 'sr' }, 'Add a box'))))])];
}

function cellNode(c, old) {
  const replace = () => pickImage((id) => api('cell_update', { id: c.id, media_id: id })), src = `/media/${c.media_id}`;
  const img = c.media_id && (old.get(src) || el('img', { src, alt: c.name, draggable: false, decoding: 'async' }));
  old.delete(src); // two boxes may show the same picture; one element cannot be in both
  const n = el('div', { class: 'cell' + (c.media_id ? '' : ' missing') },
    el('button', { type: 'button', class: 'shot', title: c.media_id ? 'Look closer' : 'Click, drop or paste a picture', 'aria-label': `${c.name}, ${c.media_id ? 'look closer' : 'not drawn yet, add a picture'}`,
      onclick: c.media_id ? () => { $('#zoomed img').src = src; $('#zoomed').showModal(); } : replace }, img || el('span', {}, el('b', {}, 'Not drawn yet'), 'Click, drop or paste')),
    el('input', { class: 'name', value: c.name, placeholder: 'Name', 'aria-label': 'Name of this picture', oninput: (e) => saveLater('cell_update', c, 'name', e.target.value) }),
    el('div', { class: 'acts' }, c.media_id && btn('Replace', replace), btn('Prompt', () => { S.prompt = S.prompt === c.id ? null : c.id; renderSheets(); }), el('span', { class: 'spacer' }),
      iconBtn('trash', c.media_id ? 'Delete the picture' : 'Delete this box', () => removeCell(c), 'danger')),
    S.prompt === c.id && el('textarea', { value: c.prompt, rows: 3, placeholder: 'Prompt for this picture', 'aria-label': 'Prompt for this picture', oninput: (e) => saveLater('cell_update', c, 'prompt', e.target.value) }));
  n.dataset.id = c.id;
  return n;
}

async function addSheet(type) {
  const s = await run(() => api('sheet_add', { project_id: S.pid, type }));
  if (!s) return;
  openSheet(s.id);
  $('#sheet-name').focus();
}
async function addCell(s, section) {
  const c = await run(() => api('cell_add', { sheet_id: s.id, section, after_id: s.cells.filter((x) => x.section === section).at(-1)?.id }));
  if (c) $(`.cell[data-id="${c.id}"] .name`)?.focus();
}
// A drawn box first goes back to "Not drawn yet"; an empty box goes away.
async function removeCell(c) {
  if (!c.media_id) return change([['cell_add', { sheet_id: c.sheet_id, section: c.section, name: c.name, prompt: c.prompt }]], () => api('cell_delete', { id: c.id }));
  if (await ask({ title: `Delete the picture of ${c.name || 'this box'}?`, text: 'The box stays and shows that it is not drawn yet. This cannot be undone.', ok: 'Delete', danger: true })) run(() => api('cell_update', { id: c.id, media_id: null }));
}
async function removeSheet(s) {
  if (!await ask({ title: `Delete ${sheetName(s)}?`, text: `${count(drawn(s).length, 'picture')} and the words go too. Scenes stay, without this sheet. This cannot be undone.`, ok: 'Delete', danger: true })) return;
  S.undo = [];
  run(() => api('sheet_delete', { id: s.id }));
}

// Which sheets a scene uses is edited from both sides with the same chips.
function chips(linked, others, label, open, link) {
  return el('div', { class: 'chips' },
    linked.map(([id, name]) => el('span', { class: 'chip' }, el('button', { type: 'button', onclick: () => open(id) }, name), el('button', { type: 'button', title: `Remove ${name}`, 'aria-label': `Remove ${name}`, onclick: () => link(id, false) }, icon(ICON.close)))),
    others.length > 0 && el('select', { 'aria-label': label, onchange: (e) => { const id = Number(e.target.value); e.target.blur(); link(id, true); } }, el('option', { value: '' }, label), others.map(([id, name]) => el('option', { value: id }, name))));
}
const linkSheet = (id, scene, on) => {
  const op = (x) => [x ? 'sheet_link' : 'sheet_unlink', { id, scene_ids: [scene] }];
  return change([op(!on)], () => api(...op(on)));
};
function sheetChips(scene) {
  if (!sheets().length) return el('div', {}, btn('Make the first sheet', () => setPage('sheets')));
  const [on, off] = [true, false].map((x) => sheets().filter((s) => scene.sheet_ids.includes(s.id) === x).map((s) => [s.id, sheetName(s)]));
  return chips(on, off, 'Add a sheet', openSheet, (id, x) => linkSheet(id, scene.id, x));
}
function sceneChips(sheet) {
  const [on, off] = [true, false].map((x) => scenes().filter((s) => s.sheet_ids.includes(sheet.id) === x));
  return chips(on.map((s) => [s.id, `Scene ${s.number}`]), off.map((s) => [s.id, `${s.number}. ${(s.description || s.narration).slice(0, 40)}`]), 'Add to a scene',
    (id) => { setPage('board'); const key = `scene:${id}`; select([key]); reveal(key, READ); }, (id, x) => linkSheet(sheet.id, id, x));
}

// ---------- project menu ----------
const closeMenu = () => { $('#menu').hidden = true; $('#btn-project').setAttribute('aria-expanded', 'false'); };
function openMenu() {
  const m = $('#menu'), p = S.p;
  const item = (label, fn, side) => el('button', { type: 'button', class: 'item-btn', onclick: () => { closeMenu(); Promise.resolve(fn()).catch((e) => toast(e.message, true)); } }, el('span', {}, label), side && el('span', { class: 'muted' }, side));
  const others = S.projects.map((x) => { const b = item(x.title || 'Untitled', () => openProject(x.id), fmt(x.total_dur)); if (x.id === S.pid) b.setAttribute('aria-current', 'true'); return b; });
  m.replaceChildren(...[
    el('div', { class: 'list' }, others), item('New storyboard', newProject), item('Open a .zip', openZip), el('hr'),
    item('About this video', () => setPanel('project')), item('Copy board for AI', copyBoard), item('Save as .zip', () => save('zip')),
    el('details', {}, el('summary', {}, 'Export and import'), item('Whole board (Markdown)', () => save('markdown')), item('Narration script', () => save('narration')), item('Shot list (CSV)', () => save('csv')), item('Video generation list', () => save('video')), item('YouTube upload text', () => save('youtube')),
      item('storyboard.json with sketches', exportJson), item('Import storyboard.json', importJson)),
    S.inbox?.length > 0 && item(`Bring ${count(S.inbox.length, 'unsorted note')} here`, () => run(async () => { for (const i of S.inbox) await api('idea_update', { id: i.id, project_id: p.id }); })),
    el('hr'), item('Connect AI', openAgent), item('Storage', openStorage), el('hr'), item('Delete this storyboard', deleteProject)].filter(Boolean));
  m.hidden = false;
  $('#btn-project').setAttribute('aria-expanded', 'true');
}
async function newProject() {
  const title = await ask({ title: 'New storyboard', input: '', ok: 'Create' });
  if (title === null) return;
  const p = await run(() => api('project_add', { title: title || 'Untitled' }));
  if (!p) return;
  await openProject(p.id);
  addScene();
}
async function deleteProject() {
  if (await ask({ title: `Delete "${S.p.title}"?`, text: `${count(scenes().length, 'scene')} and their pictures are removed from disk. This cannot be undone.`, ok: 'Delete', danger: true })) {
    const id = S.pid;
    run(async () => { await api('project_delete', { id }); S.sel.clear(); S.panel = null; });
  }
}
function openZip() {
  const f = $('#zip-pick');
  f.value = '';
  f.onchange = async () => {
    if (!f.files[0]) return;
    toast('Opening…');
    try { await openProject((await send('/api/project.zip', { body: f.files[0] })).id); } catch (e) { toast(e.message, true); }
  };
  f.click();
}
function save(format) {
  el('a', { href: `/api/export?${new URLSearchParams({ id: S.pid, format })}`, download: '' }).click();
  toast('Saving to your Downloads folder');
}
async function importJson() {
  const path = await ask({ title: 'Import storyboard.json', text: 'Full path of a storyboard.json. Pictures in sketches/cut_NN.png next to it come along.', input: recall('path.import') || '', ok: 'Import' });
  if (!path) return;
  remember('path.import', path);
  await openProject((await api('project_import', { path })).id);
}
async function exportJson() {
  const path = await ask({ title: 'Export storyboard.json', text: 'Full path to write. Pictures go to a sketches folder next to it.', input: recall('path.export') || '', ok: 'Export' });
  if (!path) return;
  remember('path.export', path);
  toast(`Wrote ${(await api('project_export', { id: S.pid, path })).written}`);
}
// WebKit only lets a click copy text it already has or has been promised, so the text goes in as a promise.
async function copyText(text) {
  try {
    if (navigator.clipboard?.write && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': Promise.resolve(text).then((t) => new Blob([t], { type: 'text/plain' })) })]);
    else throw new Error('no clipboard');
  } catch { // plain http on another device has no clipboard API
    const t = el('textarea', { value: await text, style: 'position:fixed;opacity:0' });
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    if (!ok) return toast('Copying was blocked. Use Export instead.', true);
  }
  toast('Copied');
}
const copyBoard = () => copyText(api('project_render', { id: S.pid, format: 'markdown' }).then((r) => r.text));

// ---------- preview ----------
let show = null;
function play() {
  const list = scenes(), total = S.p.total_dur;
  if (!total) return;
  const box = $('#player');
  box.style.setProperty('--ratio', S.p.aspect === '9:16' ? 9 / 16 : 16 / 9);
  const img = el('img', { alt: '' }), only = el('div', { class: 'words-only' }), cap = el('div', { class: 'cap' }), speech = el('div', { class: 'speech' }), time = el('span', {});
  const toggle = btn('Pause', () => { show.on = !show.on; toggle.textContent = show.on ? 'Pause' : 'Play'; if (show.on && show.t >= total) show.t = 0; });
  const track = list.map((s) => { const b = el('button', { title: `Scene ${s.number}`, 'aria-label': `Go to scene ${s.number}`, onclick: () => { show.t = s.start; } }); b.style.flex = `${s.dur} 1 0`; return b; });
  box.replaceChildren(el('div', { class: 'screen' }, img, only, cap), speech, el('div', { class: 'bar' }, toggle, el('div', { class: 'track' }, track), time, btn('Close', stop)));
  box.hidden = false;
  toggle.focus();
  for (const id of new Set(list.flatMap((s) => [s.media_id, ...(s.keyframes || []).map((k) => k.media_id)]).filter(Boolean))) new Image().src = `/media/${id}`;
  show = { t: onlyScene()?.start || 0, on: true, last: performance.now(), toggle, list };
  const step = (now) => {
    if (!show) return;
    if (show.on) show.t = Math.min(total, show.t + (now - show.last) / 1000);
    show.last = now;
    if (show.on && show.t >= total) { show.on = false; toggle.textContent = 'Play'; }
    const { scene, local } = sceneAt(list, show.t), f = frameAt(scene, local), src = f.media_id ? `/media/${f.media_id}` : '';
    if ((img.getAttribute('src') || '') !== src) { if (src) img.src = src; else img.removeAttribute('src'); }
    img.hidden = !src; only.hidden = !!src;
    only.textContent = scene.description;
    img.style.transformOrigin = `${f.x * 100}% ${f.y * 100}%`;
    img.style.transform = `scale(${f.zoom})`;
    cap.textContent = f.caption || scene.overlay;
    speech.textContent = scene.narration;
    time.textContent = `${fmt(show.t)} / ${fmt(total)}`;
    show.scene = scene;
    list.forEach((s, i) => { track[i].style.setProperty('--p', `${s.dur ? Math.max(0, Math.min(1, (show.t - s.start) / s.dur)) * 100 : 0}%`); });
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function stop() {
  const s = show?.scene;
  show = null;
  $('#player').hidden = true;
  $('#player').replaceChildren();
  if (s) { select([keyOf('scene', s)]); reveal(keyOf('scene', s)); }
}

// ---------- keyboard ----------
document.addEventListener('keydown', (e) => {
  if ($('#dialog').open || $('#zoomed').open || e.isComposing) return;
  const mod = e.metaKey || e.ctrlKey;
  if (show) {
    const i = show.list.indexOf(show.scene);
    if (e.key === 'Escape') stop();
    else if (e.key === ' ') { e.preventDefault(); show.toggle.click(); } else if (e.key === 'ArrowRight') show.t = show.list[i + 1]?.start ?? show.t;
    else if (e.key === 'ArrowLeft') show.t = show.list[Math.max(0, i - 1)].start;
    return;
  }
  if (e.key === 'Escape') {
    if (!$('#menu').hidden) return closeMenu();
    if (typing()) return document.activeElement.blur();
    if (S.panel) return setPanel(null);
    return select([]);
  }
  if (S.page === 'sheets') { // the rest is for cards on the board
    if (!typing() && mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    return;
  }
  if (mod && ['=', '+', '-', '0'].includes(e.key)) { e.preventDefault(); return e.key === '-' ? zoomBy(1 / 1.2) : e.key === '0' ? zoomBy(1 / S.view.z) : zoomBy(1.2); }
  if (typing() || !S.p) return;
  if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); return undo(); }
  if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); return select(all().map((i) => i.key)); }
  if (mod) return;
  if (e.key === ' ' && !e.target.closest?.('button, summary')) { e.preventDefault(); if (!S.drag && !e.repeat) recentre(); return; }
  if (e.key === 'Backspace' || e.key === 'Delete') return removeSelected();
  if (e.key === 'Enter' && onlyScene() && e.target.closest?.('.item, body') === e.target) return setPanel('scene');
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && scenes().length) {
    e.preventDefault();
    const i = scenes().indexOf(onlyScene()), n = Math.max(0, Math.min(scenes().length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)));
    const key = keyOf('scene', scenes()[n]);
    select([key]); reveal(key);
  }
});
// Tab moves through the cards; the focused one is the selected one.
$('#items').addEventListener('focusin', (e) => {
  const key = e.target.matches('.item') && e.target.matches(':focus-visible') && e.target.dataset.key;
  board.scrollTo(0, 0); // the browser scrolls a focused card into view; the board pans instead
  if (key && !S.drag && !S.sel.has(key)) { select([key]); reveal(key); }
});

$('#btn-project').addEventListener('click', () => ($('#menu').hidden ? openMenu() : closeMenu()));
document.addEventListener('click', (e) => { if (!e.target.closest('#menu, #btn-project')) closeMenu(); });
// A button pressed with the mouse gives up the focus, or Space would press it again instead of centring the board.
document.addEventListener('click', (e) => { if (e.detail) e.target.closest('button, summary')?.blur(); });
for (const p of ['board', 'sheets']) $('#page-' + p).addEventListener('click', () => setPage(p));
$('#zoomed').addEventListener('click', () => $('#zoomed').close());
$('#btn-comments').addEventListener('click', () => setPanel(S.panel === 'comments' ? null : 'comments'));
$('#btn-play').addEventListener('click', play);
$('#btn-scene').addEventListener('click', () => addScene());
$('#btn-note').addEventListener('click', () => addNote());
$('#btn-image').addEventListener('click', () => pickImage((id) => addNote(null, { media_id: id, w: CARD.w })));
$('#btn-out').append(icon(ICON.minus));
$('#btn-in').append(icon(ICON.plus));
$('#btn-out').addEventListener('click', () => zoomBy(1 / 1.25));
$('#btn-in').addEventListener('click', () => zoomBy(1.25));
$('#btn-100').addEventListener('click', () => zoomBy(1 / S.view.z));
$('#btn-fit').addEventListener('click', () => fit());
$('#btn-tidy').addEventListener('click', async () => {
  const items = all().map((i) => ({ type: i.type, id: i.row.id, x: i.row.x, y: i.row.y }));
  const back = S.p.board === 'free' ? { project_id: S.pid, items } : { project_id: S.pid, items: items.filter((i) => i.type === 'idea') };
  await change([['board_arrange', back]], () => api('board_arrange', { project_id: S.pid }));
  fit();
});
window.addEventListener('resize', applyView);

setPage(S.page);
poll();
setInterval(poll, 2000);
