// Starts everything up, reads the keys, and draws one frame after another without ever getting ahead of the graphics card.
import { createGL } from './gl.js';
import { Renderer, compile } from './render.js';
import { Scene } from './scene.js';
import { buildCity, crossing, facing, streetAt, hasSignal, signalAt } from './plan.js';
import { Pace } from './pace.js';
import { PLACES, hood } from './city.js';
import { SPANS } from './world.js';
import { Detail } from './detail.js';
import { Traffic } from './traffic.js';
import { Ride, MPH } from './ride.js';
import { BikeView, flight } from './view.js';
import { Sound } from './sound.js';
import { UI, VIEWS } from './ui.js';
import { FINDS, look, deckShare } from './finds.js';
import { inside, toSegment } from './geo.js';
import { clamp, lerp, smooth, wrapAngle, cross3, dot3, sub3 } from './math.js';
import { picture, differs } from './check.js';
import T from '../design/tokens.json' with { type: 'json' };

const query = new URLSearchParams(location.search), $ = (id) => document.getElementById(id), canvas = $('view'), KEY = 'bikenyc';
const CROWD = { Low: [14, 40], Standard: [36, 140], High: [48, 220] };
const FLIGHT = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.01 : 3; // seconds between the street and the map
const LINES = ['Use the bell, that is what it is for!', 'Nice basket.', 'I am standing here!', 'Watch the coffee!', 'Other side, pal.', 'You are lucky I am in a good mood.', 'Street is over there!', 'Excuse you.'];

// ---------------------------------------------------------------- what is remembered
const save = { finds: new Set(), hoods: new Set(), docks: new Set(), odo: 0, set: { sound: true, hour: T.time.startHour, view: 'bars', quality: 'Standard', hud: true } };
try { const s = JSON.parse(localStorage.getItem(KEY)); for (const k of ['finds', 'hoods', 'docks']) save[k] = new Set(s[k]); save.odo = +s.odo || 0; Object.assign(save.set, s.set); } catch { /* a first visit, or storage is not allowed here */ }
const remember = () => { try { localStorage.setItem(KEY, JSON.stringify({ finds: [...save.finds], hoods: [...save.hoods], docks: [...save.docks], odo: save.odo, set: save.set })); } catch { /* nothing to do about it */ } };
if (query.get('q')) save.set.quality = query.get('q'); if (query.get('hour')) save.set.hour = +query.get('hour');
if (!CROWD[save.set.quality]) save.set.quality = 'Standard'; if (!VIEWS.some(([, v]) => v === save.set.view)) save.set.view = 'bars'; if (!(save.set.hour >= 0 && save.set.hour < 24)) save.set.hour = T.time.startHour;

const breathe = () => new Promise((done) => setTimeout(done, 0)); // lets the page paint between slow steps
const fail = (text) => { $('loading').textContent = text; document.body.dataset.mode = 'loading'; };

async function start() {
  const gl = createGL(canvas); if (!gl) return fail('This needs WebGL 2, which this browser does not offer.');
  const log = {}, step = async (name, f) => { await breathe(); const t = performance.now(), r = f(); log[name] = Math.round(performance.now() - t); return r; };
  const programs = await step('shaders sent', () => compile(gl)), city = await step('city', buildCity), scene = await step('scene', () => new Scene(gl, city)), bike = await step('bike', () => new BikeView(gl));
  const R = await step('renderer', () => new Renderer(gl, save.set.quality, programs)), detail = await step('detail', () => new Detail(gl, city, R.names)), traffic = await step('traffic', () => new Traffic(gl, city, detail)), ride = new Ride(city);
  const S = { mode: 'intro', paused: false, time: 0, cam: null, move: null, up: 0, turn: 0, map: { x: 0, z: 0, h: 2300 }, hood: '', wheelie: 0, hands: 0, greens: 0, hopped: false, docked: false, waited: false };
  const keys = new Set(); let sound = null, lamps = [], nearDock = null, tick = 0, shoot = false, dead = false;
  R.hour(save.set.hour); traffic.count(...CROWD[save.set.quality]);

  // -------------------------------------------------------------- going places
  const settle = () => { traffic.seeded = null; S.node = null; S.greens = 0; S.stopped = 0; traffic.hood = hood(ride.x, ride.z); bike.camYaw = ride.yaw; };
  function goPlace(i) {
    const p = PLACES[i], n = crossing(city, p.a, p.b), span = p.bridge && SPANS.find((s) => s.name === p.hood);
    if (span) { ride.place(span.p.x + span.dx * span.len * 0.012, span.p.z + span.dz * span.len * 0.012, Math.atan2(span.dx, -span.dz)); ride.bridge(); } else { const yaw = facing(city, n, p.face); ride.place(n.x + Math.sin(yaw) * 15, n.z - Math.cos(yaw) * 15, yaw); }
    settle();
  }
  /** Put the bike on the street nearest to a point. */
  function goNear(x, z) {
    let best = null, bd = 1e9;
    for (const reach of [80, 400, 3000]) { for (const e of city.edgeGrid.near(x, z, reach)) { const h = toSegment(x, z, city.nodes[e.a], city.nodes[e.b]); if (h.d < bd) { bd = h.d; best = { e, k: h.k }; } } if (best) break; }
    if (!best) return;
    const { e } = best, a = city.nodes[e.a], dir = e.dir || (Math.sin(ride.yaw) * e.dx - Math.cos(ride.yaw) * e.dz < 0 ? -1 : 1), s = clamp(best.k * e.len, Math.min(14, e.len / 2), Math.max(e.len - 14, e.len / 2)), off = e.dir ? 0 : 1.6 * dir;
    ride.place(a.x + e.dx * s - e.dz * off, a.z + e.dz * s + e.dx * off, Math.atan2(e.dx * dir, -e.dz * dir)); settle();
  }

  // -------------------------------------------------------------- what the buttons do
  // S.up runs from 0 in the street to 1 over the city, and can turn back at any moment. S.move joins two cameras in the street.
  const blend = (seconds) => { S.move = { from: S.low, at: [ride.x, ride.y, ride.z], t: 0, seconds }; };
  const change = (mode) => { S.mode = mode; keys.clear(); ui.mode(mode === 'intro' ? 'ride' : mode); };
  const over = (h) => { S.map = { x: ride.x, z: ride.z, h }; };
  const act = {
    menu(open) { S.paused = open; keys.clear(); ui.menu(open); if (!open) canvas.focus(); remember(); },
    ride() { if (S.paused) act.menu(false); if (S.mode === 'photo') blend(0.8); if (S.mode !== 'ride') change('ride'); bike.look = { yaw: 0, pitch: 0 }; canvas.focus(); },
    map() { if (S.paused) act.menu(false); if (S.mode === 'photo') blend(0.8); if (S.up === 0) over(2300); change('map'); },
    photo() { if (S.paused) act.menu(false); bike.camYaw = ride.yaw; bike.look = { yaw: 2.5, pitch: 0.02 }; bike.dist = 3.6; blend(0.8); change('photo'); },
    shoot() { shoot = true; },
    look() { act.set('view', VIEWS[(VIEWS.findIndex(([, v]) => v === save.set.view) + 1) % VIEWS.length][1]); },
    place(i) { goPlace(i); act.ride(); },
    set(key, v) { if (key === 'view' && v !== save.set.view) { blend(0.7); bike.look = { yaw: 0, pitch: 0 }; ui.view(v); } save.set[key] = v; if (key === 'hour') R.hour(v); if (key === 'quality') { R.quality(v); traffic.count(...CROWD[v]); } if (key === 'sound') sound?.mute(!v); if (key === 'hud') document.body.classList.toggle('bare', !v); remember(); },
    runsOn: () => { const x = gl.getExtension('WEBGL_debug_renderer_info'); return `Runs on ${x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'your graphics card'}. ${R.w} by ${R.h}, ${Math.round(R.stats.tris / 1000)}k triangles, ${Math.round(1000 / pace.ms)} frames a second, ${pace.uneven}% of them late.`; },
  };
  const ui = new UI(act, save, city); ui.view(save.set.view); document.body.classList.toggle('bare', !save.set.hud);
  const found = (f) => { save.finds.add(f.id); ui.toast(f.title, f.line, `(${save.finds.size} of ${FINDS.length})`, true); sound?.event('find'); remember(); };

  // -------------------------------------------------------------- keys and pointer
  const alias = { ArrowUp: 'KeyW', ArrowDown: 'KeyS', ArrowLeft: 'KeyA', ArrowRight: 'KeyD', ShiftRight: 'ShiftLeft' };
  const wake = () => { if (sound) { if (sound.ctx.state === 'suspended') sound.ctx.resume(); return; } const A = window.AudioContext; if (!A) return; sound = new Sound(new A()); if (!save.set.sound) sound.out.gain.value = 0; };
  const press = (code) => {
    if (S.mode === 'intro') change('ride');
    if (code === 'Escape') return S.paused ? act.menu(false) : S.mode === 'ride' ? act.menu(true) : act.ride();
    if (S.paused) return;
    if (code === 'KeyM') return S.mode === 'map' ? act.ride() : act.map();
    if (code === 'KeyP') return S.mode === 'photo' ? act.ride() : act.photo();
    if (code === 'Enter' && S.mode === 'photo') return act.shoot();
    if (S.mode !== 'ride') return;
    if (code === 'Space') keys.add('hop'); else if (code === 'KeyH') act.set('hud', !save.set.hud); else if (code === 'KeyV') act.look(); else if (code === 'KeyR') goNear(ride.x, ride.z);
    else if (code === 'KeyB') { sound?.bell(); for (const p of traffic.people) if (p.d < 14) p.fast = true; }
    else if (code === 'KeyE' && nearDock) { save.docks.add(nearDock.id); S.docked = true; ride.v = 0; sound?.event('dock'); ui.toast('A fresh bike', 'Battery full, brakes a little sharper.', `(${save.docks.size} racks used)`); remember(); }
  };
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return; wake(); const code = alias[e.code] || e.code;
    if (S.paused && code !== 'Escape') return; // the menu is ordinary buttons
    if (code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat) press(code); keys.add(code);
  });
  addEventListener('keyup', (e) => keys.delete(alias[e.code] || e.code)); addEventListener('blur', () => keys.clear());
  for (const b of document.querySelectorAll('[data-hold]')) { b.onpointerdown = (e) => { wake(); b.setPointerCapture(e.pointerId); press('touch'); keys.add(b.dataset.hold); }; b.onpointerup = b.onpointercancel = () => keys.delete(b.dataset.hold); }
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { wake(); if (S.mode === 'intro') return change('ride'); drag = { x: e.clientX, y: e.clientY, far: 0 }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.far += Math.abs(dx) + Math.abs(dy);
    if (S.mode === 'map') { const k = S.map.h * 1.5 / innerHeight; if (S.up === 1) { S.map.x = clamp(S.map.x - dx * k, -2600, 2600); S.map.z = clamp(S.map.z - dy * k * 1.3, -17500, 4200); } }
    else { bike.look.yaw += (S.mode === 'photo' ? 1 : -1) * dx * 0.005; bike.look.pitch = clamp(bike.look.pitch + (S.mode === 'photo' ? -1 : 1) * dy * 0.004, -1, 1); }
  });
  canvas.addEventListener('pointerup', (e) => { if (drag && S.mode === 'map' && drag.far < 6 && S.up === 1) { const at = under(e.clientX, e.clientY); if (at) { goNear(...at); act.ride(); } } drag = null; }); canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const k = Math.exp(clamp(e.deltaY, -120, 120) * 0.0016); if (S.mode === 'map') S.map.h = clamp(S.map.h * k, 260, 4200); if (S.mode === 'photo') bike.dist = clamp(bike.dist * k, 1.6, 9); if (S.mode === 'ride' && save.set.view === 'above') bike.up = clamp(bike.up * k, T.lens.above.nearest, T.lens.above.farthest); }, { passive: false });
  addEventListener('visibilitychange', () => { keys.clear(); if (document.hidden) { pace.last = 0; remember(); sound?.ctx.suspend(); } else sound?.ctx.resume(); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dead = true; fail('The graphics card stopped. Reload the page to ride on.'); });

  // -------------------------------------------------------------- cameras
  const lens = (c) => { const k = Math.tan(c.fov / 2), right = cross3(c.fwd, c.up); return { k, right, wide: k * innerWidth / innerHeight }; };
  const project = (c) => { const { k, right, wide } = lens(c); return ([x, y, z]) => { const d = sub3([x, y, z], c.eye), f = dot3(d, c.fwd); if (f < 1) return null; const px = dot3(d, right) / f / wide, py = dot3(d, c.up) / f / k; return Math.abs(px) > 1 || Math.abs(py) > 1 ? null : { x: (px + 1) / 2 * innerWidth, y: (1 - py) / 2 * innerHeight }; }; };
  const under = (mx, my) => { const c = S.cam, { k, right, wide } = lens(c), a = (mx / innerWidth * 2 - 1) * wide, b = (1 - my / innerHeight * 2) * k, d = [0, 1, 2].map((i) => c.fwd[i] + right[i] * a + c.up[i] * b); if (d[1] > -0.02) return null; const t = -c.eye[1] / d[1]; return [c.eye[0] + d[0] * t, c.eye[2] + d[2] * t]; };
  const solid = (x, y, z) => { for (const b of city.solid.at(x, z)) if (y < 14 && inside(b.poly, x, z)) return true; return false; };
  function camera(dt) {
    const m = S.map, flying = S.mode === 'map', aim = bike.camera(ride, S.mode === 'photo' ? 'photo' : save.set.view, dt, keys.has('KeyQ'), solid); let low = aim;
    if (S.move) { // two cameras in the street, both carried along with the bike
      S.move.t += dt / S.move.seconds; const { from: a, at, t } = S.move, k = smooth(0, 1, t); if (t >= 1 || !a) S.move = null;
      else low = bike.pose([0, 1, 2].map((i) => lerp(a.eye[i] + [ride.x, ride.y, ride.z][i] - at[i], aim.eye[i], k)), a.yaw + wrapAngle(aim.yaw - a.yaw) * k, lerp(a.pitch, aim.pitch, k), 0, lerp(a.fov, aim.fov, k));
    }
    S.up = clamp(S.up + (flying ? dt : -dt) / FLIGHT); if (!S.up && S.mode === 'intro') S.mode = 'ride';
    document.body.classList.toggle('flying', S.up > 0 && S.up < 1); S.low = low; if (!S.up) { S.turn = 0; return low; }
    const c = flight(bike, low, bike.pose([m.x, m.h, m.z + m.h * 1.0951], 0, -0.74, 0, 0.9), smooth(0, 1, S.up), S.turn); S.turn = c.turn; return c;
  }

  // -------------------------------------------------------------- one step of the world
  function world(dt) {
    S.time += dt; const live = S.mode === 'ride', on = (k) => live && keys.has(k), r = ride, odo = r.odo;
    if (tick % 12 === 0) {
      r.posts = []; for (const c of scene.treeCells) { const b = c.box; if (r.x > b[0] && r.x < b[3] && r.z > b[2] && r.z < b[5]) for (const i of c.list) { const x = city.trees[i * 6], z = city.trees[i * 6 + 1]; if (Math.abs(x - r.x) < 12 && Math.abs(z - r.z) < 12) r.posts.push([x, z, 0.2]); } }
      r.still = detail.statics.flatMap((d) => d.cars.filter((c) => Math.abs(c.x - r.x) < 16 && Math.abs(c.z - r.z) < 16)).map((c) => ({ x: c.x, z: c.z, yaw: c.yaw, len: 4.8 }));
      nearDock = Math.abs(r.v) < 3 && detail.docks.find((d) => Math.hypot(d.x - r.x, d.z - r.z) < 13) || null; if (nearDock && nearDock !== S.told) { S.told = nearDock; ui.keys([['E', 'Change bikes']]); } else if (!nearDock && S.told) { S.told = null; ui.hideKeys(); }
    }
    r.cars = [...(r.still || []), ...traffic.cars.filter((c) => Math.hypot(c.x - r.x, c.z - r.z) < 14)];
    r.step(dt, { pedal: on('KeyW'), brake: on('KeyS'), turn: (on('KeyD') ? 1 : 0) - (on('KeyA') ? 1 : 0), stand: on('ShiftLeft'), skid: on('KeyC'), wheelie: on('KeyX'), hands: on('KeyZ'), hop: on('hop') }); keys.delete('hop');
    save.odo += r.odo - odo; if (save.odo > 60 && !S.told) ui.hideKeys();
    for (const [kind, force] of r.events.splice(0)) { if (kind === 'end') ui.toast('That is as far as the map goes', 'Turn round and ride back.'); else sound?.event(kind, force); if (kind === 'hop') S.hopped = true; }
    traffic.update([r.x, 1.6, r.z], dt, S.time, r);
    for (const c of traffic.cars) if (c.honk) { c.honk = 0; sound?.horn(Math.hypot(c.x - r.x, c.z - r.z)); }
    for (const p of traffic.people) { if (p.d < 1.3 && Math.abs(r.v) > 1 && S.time - (S.spoke || -9) > 5) { S.spoke = S.time; ui.say(LINES[Math.floor(p.seed * LINES.length)]); } if (p.fast && p.d > 16) p.fast = false; }
    if (live) notice(dt);
  }
  /** Lights passed, tricks held, names of streets, and finds. */
  function notice(dt) {
    const r = ride, v = Math.abs(r.v);
    S.wheelie = r.pitch > 0.3 && v > 1 ? S.wheelie + dt : 0; S.hands = keys.has('KeyZ') && v > 2 ? S.hands + dt : 0;
    if (tick % 15) return;
    const at = r.deck ? { name: r.deck.name, cross: null } : streetAt(city, r.x, r.z), t = deckShare(r), h = t > 0.3 && t < 0.7 ? (r.x < 0 ? 'Hudson River' : 'East River') : t >= 0.7 ? S.hood : hood(r.x, r.z);
    if (at) ui.street({ street: at.name, cross: at.cross, hood: h }); S.street = at?.name;
    if (h !== S.hood) { S.hood = h; ui.title(h); traffic.hood = h; if (!r.deck) save.hoods.add(h); remember(); }
    if (at?.edge) {
      const e = at.edge, dir = Math.sin(r.yaw) * e.dx - Math.cos(r.yaw) * e.dz > 0 ? 1 : -1, node = city.nodes[dir > 0 ? e.b : e.a], d = Math.hypot(node.x - r.x, node.z - r.z), uptown = Math.abs(e.dz) > 0.7;
      if (d < 9 && node !== S.node && hasSignal(city, node)) { S.node = node; S.greens = signalAt(node.x, node.z, uptown, S.time) === 'stop' ? 0 : S.greens + 1; }
      const light = d < 45 && hasSignal(city, node) ? signalAt(node.x, node.z, uptown, S.time) : '';
      if (v < 0.3 && light === 'stop') S.stopped += dt * 15; else if (light === 'go' && S.stopped > 4) { S.waited = true; S.stopped = 0; } else if (v > 0.3) S.stopped = 0;
      if (v < 0.3) S.greens = 0;
    }
    const f = look({ ride: r, t, miles: save.odo / 1609.34, wheelie: S.wheelie, hands: S.hands, waited: S.waited, greens: S.greens, night: R.light.night, docked: S.docked, hopped: S.hopped, hoods: save.hoods.size }, save.finds)[0]; if (f) found(f);
  }

  // -------------------------------------------------------------- one frame
  function frame(dt) {
    tick++;
    if (!S.paused && S.mode !== 'photo') for (let left = dt; left > 1e-4; left -= 1 / 60) world(Math.min(left, 1 / 60));
    R.resize(innerWidth, innerHeight); const c = camera(dt), high = c.eye[1] - ride.y * (1 - S.up), mph = Math.round(Math.abs(ride.v) * MPH), first = Math.hypot(...sub3(c.eye, bike.head(ride))) < 0.55; S.cam = c; // too close to show the head
    detail.update([ride.x, 1.6, ride.z], R.q.detail); ui.speed(mph); R.gauge.set(mph, ride.effort);
    detail.fill(c.eye, () => traffic.fillCars(c.eye)); traffic.fillPeople();
    if (tick % 10 === 1) lamps = R.light.night > 0.02 ? detail.lamps.map((l) => [Math.hypot(l[0] - ride.x, l[2] - ride.z), l]).sort((a, b) => a[0] - b[0]).slice(0, 12).map(([, l]) => [...l, 16]) : [];
    if (tick % 6 === 1 && S.mode === 'ride') ui.minimap(ride, detail.docks);
    let car = null; if (sound) for (const c of traffic.cars) { const dx = c.x - ride.x, dz = c.z - ride.z, d = Math.hypot(dx, dz); if (c.v > 1 && d < 40 && !(car?.d < d)) car = { d, v: c.v, side: (dx * Math.cos(ride.yaw) + dz * Math.sin(ride.yaw)) / Math.max(d, 1) }; }
    sound?.update(ride, traffic.people.length / 60, S.paused || S.mode !== 'ride', car);
    R.frame({ ...c, near: Math.max(0.12, high * 0.04), far: 24000, time: S.time, altitude: high, walls: scene.walls, statics: [...scene.statics, ...detail.statics], things: detail.things, people: traffic.drawn, rel: high < 200 ? bike.parts(ride, c.eye, first) : [], leaves: scene.trees(c.eye), waters: scene.waters, rider: first || high > 200 ? null : sub3([ride.x, ride.y + 1, ride.z], c.eye), steam: detail.steam, lamps, beam: [Math.sin(ride.yaw) * 0.98, -0.16, -Math.cos(ride.yaw) * 0.98, high < 60 ? 3 : 0] });
    if (S.mode === 'map') ui.placePins(project(c), spots, [ride.x, 0, ride.z]);
    if (shoot) { shoot = false; canvas.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `new-york-${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); ui.toast('Saved', `${S.street || S.hood}`); }); }
  }
  const spots = PLACES.map((p) => { const n = crossing(city, p.a, p.b); return [n.x, 0, n.z]; });

  // -------------------------------------------------------------- pacing
  // A new frame starts only when the card has finished the last one. If the simplest picture is still too
  // slow the ride stops, because a page must never hang a computer.
  const pace = new Pace(), ORDER = ['High', 'Standard', 'Low'];
  function measure(ms) {
    if (S.up > 0 && S.up < 1) pace.frames = 0; // a flight shows the whole city for a moment, which no ride does
    const said = pace.push(ms), i = ORDER.indexOf(R.qualityName); R.res = pace.res;
    if (said && i < 2) { R.quality(ORDER[i + 1]); traffic.count(...CROWD[ORDER[i + 1]]); pace.ms = 16; pace.slow = 0; pace.reset(); ui.toast('Simpler picture', `Switched to ${ORDER[i + 1]} to keep the ride smooth.`); }
    else if (said === 'stop') { dead = true; fail('This graphics card is too slow for the city, so the ride has stopped.'); }
  }
  function loop(now) {
    if (dead) return; requestAnimationFrame(loop); const due = pace.due(now);
    if (pace.fence) { if (gl.clientWaitSync(pace.fence, 0, 0) === gl.TIMEOUT_EXPIRED) return; gl.deleteSync(pace.fence); pace.fence = null; }
    if (!due) return;
    if (pace.last && document.hasFocus()) measure(now - pace.last); if (dead) return; // browsers slow down a page that nobody is using, which says nothing about the card
    const dt = clamp((now - pace.last) / 1000, 0, 0.1); pace.last = now;
    frame(dt); pace.n = (pace.n || 0) + 1; pace.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  }

  const px = new Uint8Array(4), place = PLACES.findIndex((p) => p.hood === query.get('place')); goPlace(Math.max(0, place));
  detail.update([ride.x, 1.6, ride.z], R.q.detail, 1e9);
  /** For checking from outside: move the world on, draw one frame and wait for it. With ?still nothing runs by itself. */
  window.app = { S, R, city, ride, traffic, detail, scene, bike, save, act, log, keys, pace, ready: true, goPlace, goNear, step(seconds) { for (let t = 0; t < seconds; t += 1 / 60) { tick++; world(1 / 60); } }, sound: () => sound, measure,
    look() { frame(0); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, all = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, all); return picture(all); },
    /** Compare every starting place with design/pictures.jsonl. Open the page with ?still at 1280 by 720 first. */
    async audit() {
      const now = [], was = (await (await fetch('design/pictures.jsonl')).text()).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); R.hour(T.time.startHour); save.set.view = 'bars'; S.move = null; // the record was made over the handlebars
      for (const [i, p] of PLACES.entries()) { goPlace(i); detail.update([ride.x, 1.6, ride.z], R.q.detail, 1e9); this.step(2); ride.v = 5; for (let k = 0; k < 3; k++) this.draw(); now.push({ place: p.hood, ...this.look() }); }
      return { wrong: now.flatMap((n) => differs(n, was.find((w) => w.place === n.place) ?? { missing: 0 }, T.picture.room).map((t) => `${n.place}: ${t}`)), lines: now.map((n) => JSON.stringify(n)).join('\n') };
    },
    draw(dt = 0) { const t = performance.now(); frame(dt); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return { ms: Math.round(performance.now() - t), draws: R.stats.draws, tris: R.stats.tris, err: gl.getError() }; } };
  change('intro'); if (query.has('still')) { S.mode = 'ride'; return; }
  over(700); S.up = 1; canvas.focus();
  requestAnimationFrame((t) => { pace.last = t; loop(t); });
}
start().catch((e) => { console.error(e); fail('Something went wrong while building the city.'); });
