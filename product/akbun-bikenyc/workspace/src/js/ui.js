// Everything drawn over the street: names, small map, notes, city map pins, pause menu.
import { FINDS } from './finds.js';
import { NORTH, PLACES } from './city.js';

const $ = (id) => document.getElementById(id), el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const CONTROLS = [['W', 'Pedal'], ['A D', 'Steer'], ['S', 'Brake'], ['Shift', 'Stand on the pedals'], ['Space', 'Hop'], ['C', 'Skid'], ['X', 'Wheelie, or balance at a stop'], ['X S', 'Lift the back wheel'], ['Z', 'Ride no-handed'],
  ['E', 'Change bikes at a rack'], ['B', 'Bell'], ['V', 'Change view: handlebars, behind, above'], ['Drag', 'Look round'], ['Scroll', 'Closer or further, from above'], ['Q', 'Glance back'], ['R', 'Back to the street'], ['M', 'City map'], ['P', 'Photo'], ['Esc', 'Pause'], ['H', 'Hide all this']];
const keycaps = (text) => text.split(' ').map((k) => el('kbd', { textContent: k }));
export const clock = (h) => `${(Math.floor(h) + 11) % 12 + 1}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')} ${h % 24 < 12 ? 'am' : 'pm'}`;
const part = (h) => (h < 5 || h >= 20 ? 'Night' : h < 7.2 ? 'Dawn' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 18.3 ? 'Golden hour' : 'Dusk');

/** The ways to see the ride, in the order that V goes through them. */
export const VIEWS = [['Handlebars', 'bars'], ['From behind', 'behind'], ['From above', 'above']];

export class UI {
  /** act: what the buttons do. save: the remembered state, which the menu reads. */
  constructor(act, save, city) {
    this.act = act; this.save = save; this.city = city; this.mini = $('mini').getContext('2d'); this.timers = {};
    this.keys([['W', 'Pedal'], ['A D', 'Steer'], ['S', 'Brake'], ['M', 'Map']]);
    this.pins = PLACES.map((p, i) => { const b = el('button', { textContent: p.hood, onclick: () => act.place(i) }); $('pins').append(b); return b; });
    this.me = el('button', { textContent: 'You', className: 'me', onclick: () => act.ride() }); $('pins').append(this.me);
    $('back').onclick = act.ride; $('on').onclick = act.ride; $('save').onclick = act.shoot; $('more').onclick = () => act.menu(true); $('look').onclick = (e) => { act.look(); e.currentTarget.blur(); }; // or the space bar would press it again
    $('menu').addEventListener('keydown', (e) => { const step = { ArrowDown: 1, ArrowUp: -1 }[e.code]; if (!step || e.target.type === 'range') return; const all = [...$('menu').querySelectorAll('button')]; all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus(); e.preventDefault(); });
  }
  mode(name) { document.body.dataset.mode = name; }
  text(id, s) { if ($(id).textContent !== s) $(id).textContent = s; }
  keys(list) { $('keys').replaceChildren(...list.map(([k, t]) => el('span', {}, ...keycaps(k), t))); $('keys').classList.remove('gone'); }
  hideKeys() { $('keys').classList.add('gone'); }
  flash(id, ms, off) { clearTimeout(this.timers[id]); this.timers[id] = setTimeout(off, ms); }
  title(s) { $('title').textContent = s; $('title').classList.add('on'); this.flash('title', 3200, () => $('title').classList.remove('on')); }
  say(s) { $('say').textContent = `“${s}”`; this.flash('say', 2600, () => { $('say').textContent = ''; }); }
  toast(head, line, foot, find) { $('toast').replaceChildren(el('strong', { textContent: head, className: find ? 'find' : '' }), line || '', ...(foot ? [' ', el('small', { textContent: foot })] : [])); $('toast').classList.add('on'); this.flash('toast', 5200, () => $('toast').classList.remove('on')); }

  street(s) { this.text('street', s.street); this.text('cross', s.cross ? `at ${s.cross}, ${s.hood}` : s.hood); }
  speed(mph) { this.text('mph', String(mph)); }
  minimap(r, docks) {
    const g = this.mini, R = 150, scale = 0.62, { nodes, edges } = this.city, reach = 260;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 300, 300); g.save(); g.beginPath(); g.arc(R, R, R - 2, 0, 7); g.clip(); g.fillStyle = '#26303a'; g.fillRect(0, 0, 300, 300);
    g.translate(R, R); g.rotate(-r.yaw); g.scale(scale, scale); g.translate(-r.x, -r.z);
    g.beginPath(); for (const p of this.city.shore) g.lineTo(p.x, p.z); g.closePath(); g.fillStyle = '#3a4550'; g.fill();
    for (const b of new Set(this.city.blockGrid.near(r.x, r.z, reach))) if (b.park) { g.beginPath(); for (const p of b.curb) g.lineTo(p.x, p.z); g.closePath(); g.fillStyle = '#4c7a4a'; g.fill(); }
    g.strokeStyle = '#d6dde3'; g.lineCap = 'round';
    for (const e of new Set(this.city.edgeGrid.near(r.x, r.z, reach))) { g.lineWidth = e.w * 0.8; g.beginPath(); g.moveTo(nodes[e.a].x, nodes[e.a].z); g.lineTo(nodes[e.b].x, nodes[e.b].z); g.stroke(); }
    if (r.deck) { const s = r.deck; g.lineWidth = 14; g.beginPath(); g.moveTo(s.p.x, s.p.z); g.lineTo(s.p.x + s.dx * s.len, s.p.z + s.dz * s.len); g.stroke(); }
    const dot = (x, z, c) => { if (Math.hypot(x - r.x, z - r.z) < reach) { g.beginPath(); g.arc(x, z, 11, 0, 7); g.fillStyle = c; g.fill(); } };
    for (const d of docks) dot(d.x, d.z, '#4aa3ff');
    for (const f of FINDS) if (f.at && !this.save.finds.has(f.id)) dot(f.at[0], f.at[1], '#f7c948');
    g.restore(); g.save(); g.translate(R, R);
    g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 13); g.lineTo(0, 7); g.lineTo(-12, 13); g.closePath(); g.fillStyle = '#fff'; g.strokeStyle = '#10151b'; g.lineWidth = 3; g.stroke(); g.fill();
    const a = NORTH - r.yaw; g.fillStyle = '#fff'; g.font = '700 24px "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', Math.sin(a) * 130, -Math.cos(a) * 130); g.restore();
    g.beginPath(); g.arc(R, R, R - 3, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 5; g.stroke();
  }
  /** Put the labels where `project` says. Labels that would cover an earlier one are left out. */
  placePins(project, spots, me) {
    const used = []; const put = (b, at) => { const p = project(at), w = b.offsetWidth || 90, clash = !p || used.some((u) => Math.abs(u.x - p.x) < (u.w + w) / 2 + 4 && Math.abs(u.y - p.y) < 32); b.style.visibility = clash ? 'hidden' : 'visible'; if (!clash) { used.push({ ...p, w }); b.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -46px)`; } };
    put(this.me, me); this.pins.forEach((b, i) => { put(b, spots[i]); });
  }

  menu(open) {
    $('menu').hidden = !open; document.body.classList.toggle('paused', open); if (!open) return;
    const items = [['Ride on', this.act.ride], ['City map', this.act.map], ['Photo', this.act.photo], ['Finds', () => this.finds(), `${this.save.finds.size} of ${FINDS.length}`], ['Settings', () => this.settings()], ['Controls', () => this.controls()], ['Credits', () => this.credits()]];
    const nav = $('menu').firstElementChild;
    nav.replaceChildren(...items.map(([t, f, n]) => el('button', { onclick: (e) => { for (const b of nav.children) b.removeAttribute('aria-current'); e.currentTarget.setAttribute('aria-current', 'true'); f(); } }, t, ...(n ? [' ', el('small', { textContent: n })] : []))));
    this.page(); nav.firstChild.focus();
  }
  page(...kids) { $('menu').lastElementChild.replaceChildren(...kids); }
  view(v) { $('look').textContent = `View: ${VIEWS.find(([, k]) => k === v)[0]}`; }
  controls() { this.page(el('h2', { textContent: 'Controls' }), el('dl', {}, ...CONTROLS.flatMap(([k, t]) => [el('dt', {}, ...keycaps(k)), el('dd', { textContent: t })]))); }
  credits() { this.page(el('h2', { textContent: 'Credits' }), el('p', { textContent: 'Streets, buildings, trees, people, sky and sound are all made by the code on this page while it loads. It uses no models, photographs, recordings, map data or libraries.' }), el('p', { textContent: 'The avenues and streets follow the real ones closely. The buildings between them are invented, apart from the famous ones, and so are the shops.' })); }
  finds() {
    const s = this.save, groups = new Map(); for (const f of FINDS) { if (!groups.has(f.hood)) groups.set(f.hood, []); groups.get(f.hood).push(f); }
    this.page(el('h2', { textContent: 'Finds' }), el('p', { textContent: `Neighbourhoods ridden: ${s.hoods.size}. Racks used: ${s.docks.size}. Miles: ${(s.odo / 1609.34).toFixed(1)}.` }),
      ...[...groups].flatMap(([h, list]) => [el('h3', { textContent: `${h}, ${list.filter((f) => s.finds.has(f.id)).length} of ${list.length}` }), ...list.map((f) => (s.finds.has(f.id) ? el('div', { className: 'find' }, el('b', { textContent: f.title }), el('div', { textContent: f.line })) : el('div', { className: 'find no', textContent: f.hint })))]));
  }
  settings() {
    const s = this.save.set, row = (label, ...kids) => el('div', { className: 'row' }, el('span', {}, label), el('div', {}, ...kids));
    const pick = (label, key, options) => row(label, ...options.map(([t, v]) => { const b = el('button', { textContent: t, onclick: () => { for (const o of b.parentNode.children) o.setAttribute('aria-pressed', String(o === b)); this.act.set(key, v); } }); b.setAttribute('aria-pressed', String(s[key] === v)); return b; }));
    const when = el('span', { textContent: `Time of day, ${clock(s.hour)}` }), slider = el('input', { type: 'range', min: 0, max: 23.75, step: 0.25, value: s.hour, oninput: () => { this.act.set('hour', +slider.value); when.textContent = `Time of day, ${clock(+slider.value)}`; mood.textContent = part(+slider.value); } }), mood = el('small', { textContent: part(s.hour) });
    slider.setAttribute('aria-label', 'Time of day');
    this.page(el('h2', { textContent: 'Settings' }), pick('Sound', 'sound', [['On', true], ['Off', false]]), el('div', { className: 'row' }, el('span', {}, when, ' ', mood), slider), pick('View', 'view', VIEWS),
      pick('Picture', 'quality', [['Low', 'Low'], ['Standard', 'Standard'], ['High', 'High']]), pick('Street and map', 'hud', [['On', true], ['Off', false]]),
      row('Full screen', el('button', { textContent: document.fullscreenElement ? 'Leave' : 'Enter', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => {}) })), el('p', {}, el('small', { textContent: this.act.runsOn() })));
  }
}
