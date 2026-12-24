// One traveller, one Moon, and the loop between them.

import { Camera } from './camera.js';
import { Dust } from './dust.js';
import { Fingers } from './fingers.js';
import { context } from './gl.js';
import { RING, Ground, R, toSphere } from './ground.js';
import { Guide } from './guide.js';
import { Hud } from './hud.js';
import { Journey, STEP, hands } from './journey.js';
import { clamp, len, scale, set, smooth, vec } from './math.js';
import { LINES, Narrator } from './narrator.js';
import { Pace, size } from './pace.js';
import { Renderer } from './render.js';
import { Longing } from './sky.js';
import { Sound } from './sound.js';
import { Suit } from './suit.js';
import { LANGUAGES, WORDS, pick, spell } from './words.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const canvas = $('view');
const phone = matchMedia('(pointer: coarse)').matches;
let lang = pick(document.documentElement.lang); // chosen in index.html, before any module was here
let words = WORDS[lang];

const ground = new Ground();
const dust = new Dust(ground);
const suit = new Suit();
const longing = new Longing();
const sound = new Sound();
sound.frail = phone;
const pace = new Pace();
const fingers = new Fingers();
const hand = hands();
const held = new Set();
const j = new Journey(ground, on);
let cam = new Camera(j);
let guide = new Guide();
let narrator = new Narrator((name) => sound.speak(name));
const learn = () => sound.learn(LINES.map((l) => l.name));
const hud = new Hud(words, phone);

let renderer = null;
let title = true;
let clock = 0;
let left = 0; // time not yet stepped
let last = 0;
let running = 0;
let fence = null;
let wave = 0, waving = 0; // the flag in the ground
let mouse = null;
let touched = false;
let feet = 0;
const hole = vec(); // where the flag goes in

const scene = { j, cam, suit, dust, longing, lesson: guide.lesson, width: 1, height: 1, clock: 0, wave: 0, byFlag: false };
const heard = { thrust: 0, near: 0, effort: 0, alone: 0 };
const shown = { j, cam, lens: null, lesson: guide.lesson, title: true, shells: [] };

// ---- what happens ------------------------------------------------------------

function on(what, x) {
  if (what === 'touch') {
    sound.thud(x);
    dust.kick(j.pos, j.vel, x);
    const still = len(j.vel) < 1;
    dust.print(j, feet++ % 2 ? 1 : -1);
    if (still) dust.print(j, feet++ % 2 ? 1 : -1);
    suit.jolt(x * 0.35);
  } else if (what === 'leave') {
    dust.kick(j.pos, j.vel, x * 0.6);
  } else if (what === 'landed') {
    fingers.rest();
    dust.burst(j.pos, 0.6);
    cam.blow(0.7);
    sound.tone([98, 146.8, 220], 0.028, 7);
  } else if (what === 'planted') {
    waving = 7;
    wave = 0.25;
    toSphere(hole, j.flag.u, j.flag.v, R + ground.height(j.flag.u, j.flag.v));
    dust.burst(hole);
    cam.blow(1.1);
    sound.strike();
    sound.tone([196, 246.9, 293.7, 392], 0.026, 6);
  } else if (what === 'lift') {
    sound.rustle();
  } else if (what === 'taken') {
    sound.rustle(0.5);
    suit.jolt(3);
  } else if (what === 'beat') {
    sound.tone([293.7 * (1 + x * 0.5)], 0.014, 1.1);
  } else if (what === 'launch') {
    dust.kick(j.pos, vec(), 6);
    dust.kick(j.pos, vec(), 4);
    sound.tone([65.4, 98, 130.8, 196], 0.04, 9);
  }
}

function begin() {
  if (!title || !renderer?.ready) return;
  title = cam.title = shown.title = false;
  sound.start();
  j.since = 0;
  $('title').classList.add('off');
  document.body.classList.add('out');
  canvas.focus({ preventScroll: true });
}

function again() {
  j.start();
  dust.clear();
  guide = new Guide();
  sound.silence();
  learn();
  narrator = new Narrator((name) => sound.speak(name));
  cam = new Camera(j);
  scene.cam = shown.cam = cam;
  scene.lesson = shown.lesson = guide.lesson;
  cam.title = title;
  wave = waving = 0;
  dim();
}
/** The one cut there is, so the screen goes dark for it. */
function dim() {
  const d = $('dark');
  d.classList.add('now');
  d.getBoundingClientRect();
  d.classList.remove('now');
}

/** For looking at one place: near, moon or ring. */
function skip(to) {
  if (to === 'near') scale(j.pos, j.fwd, -3 * R), scale(j.vel, j.fwd, 120);
  if (to === 'moon' || to === 'ring') {
    const [u, v] = to === 'ring' ? [RING.u - 22, RING.v + 32] : [0, 0];
    toSphere(j.pos, u, v, R + ground.height(u, v) + 6);
    set(j.vel, 0, 0, 0);
    j.hold();
    set(j.head, RING.u, 0, RING.v);
    scale(j.head, j.head, 1 / len(j.head));
  }
  j.axes();
  j.measure();
  guide.pushed = guide.turned = 9;
  for (let i = 0; i < 400; i++) {
    cam.update(1 / 60, true);
    suit.pose(j, 1 / 60);
  }
}

// ---- hands ---------------------------------------------------------------------

const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', ArrowDown: 'down', KeyW: 'go', Space: 'jump', Enter: 'jump', KeyS: 'slow', ShiftLeft: 'slow' };

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || $('how').open || e.code === 'Tab' || e.code === 'Escape') return;
  const onButton = e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter');
  if (onButton) return;
  if (KEYS[e.code]) e.preventDefault();
  if (e.repeat && !title) return;
  if (title) begin(); // and the key that begins counts, or holding it on would do nothing
  if (title) return;
  sound.touch();
  if (KEYS[e.code]) held.add(KEYS[e.code]);
  else if (e.code === 'KeyF') hand.plant = true;
  else if (e.code === 'KeyM') hear(!sound.on);
  else if (e.code === 'KeyR') again();
});
addEventListener('keyup', (e) => held.delete(KEYS[e.code]));
addEventListener('blur', letGo);
function letGo() {
  held.clear();
  fingers.clear();
  mouse = null;
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus({ preventScroll: true });
  if (title) return begin();
  canvas.setPointerCapture?.(e.pointerId);
  if (e.pointerType === 'mouse') mouse = [e.clientX, e.clientY];
  else fingers.down(e.pointerId, e.clientX, e.clientY);
});
canvas.addEventListener('pointermove', (e) => {
  let by = null;
  if (e.pointerType !== 'mouse') by = j.mode === 'moon' ? (fingers.move(e.pointerId, e.clientX, e.clientY), null) : fingers.move(e.pointerId, e.clientX, e.clientY);
  else if (mouse) {
    by = [e.clientX - mouse[0], e.clientY - mouse[1]];
    mouse = [e.clientX, e.clientY];
  }
  if (!by) return;
  const k = 2.4 / Math.min(innerWidth, innerHeight);
  hand.turned -= by[0] * k;
  hand.tipped -= by[1] * k;
});
const lifted = (e) => {
  fingers.up(e.pointerId);
  if (e.pointerType === 'mouse') mouse = null;
  if (!title) sound.touch(); // Safari counts a finger going up as a touch, not one going down
};
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, lifted);
addEventListener('touchend', () => !title && sound.touch());
$('push').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  $('push').setPointerCapture?.(e.pointerId);
  if (title) begin();
  else fingers.press(e.pointerId);
});
$('flag').addEventListener('click', () => (hand.plant = true));
for (const n of ['contextmenu', 'gesturestart', 'dblclick']) addEventListener(n, (e) => e.preventDefault());

function reach() {
  const ground = j.mode === 'moon', h = held, turnBy = (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0), jump = h.has('jump') || fingers.pushing;
  hand.turn = clamp(turnBy + (ground ? fingers.turn : 0), -1, 1);
  hand.tip = ground ? 0 : (h.has('up') ? 1 : 0) - (h.has('down') ? 1 : 0);
  hand.jump = jump;
  hand.push = jump || h.has('go') ? 1 : 0;
  hand.brake = h.has('slow') ? 1 : 0;
  hand.run = ground ? Math.max(h.has('up') || h.has('go') ? 1 : 0, fingers.run) : 0;
  touched = Boolean(hand.turn || hand.tip || hand.push || hand.brake || hand.turned || hand.tipped || fingers.first || mouse);
}

// ---- buttons ---------------------------------------------------------------------

function hear(yes) {
  sound.set(yes);
  $('sound').setAttribute('aria-pressed', String(yes));
}
$('sound').addEventListener('click', () => {
  hear(!sound.on);
  canvas.focus({ preventScroll: true });
});
$('how-open').addEventListener('click', () => {
  letGo();
  $('how').showModal();
});
$('how').addEventListener('close', () => canvas.focus({ preventScroll: true }));

/** Opens or shuts the list of languages. */
function languages(open) {
  $('langs').hidden = !open;
  $('lang').setAttribute('aria-expanded', String(open));
}
$('lang').addEventListener('click', () => languages($('langs').hidden));
addEventListener('pointerdown', (e) => {
  if (!$('menu').contains(e.target)) languages(false);
}, true);
addEventListener('keydown', (e) => {
  if (e.code === 'Escape') languages(false);
});
$('langs').addEventListener('click', (e) => {
  if (e.target.lang) speak(e.target.lang);
});
function speak(to) {
  lang = pick(to);
  words = WORDS[lang];
  try {
    localStorage.setItem('onesixth.lang', lang);
  } catch {} // it is only forgotten
  languages(false);
  write();
  hud.translate(words);
  canvas.focus({ preventScroll: true });
}

function write() {
  document.documentElement.lang = lang;
  $('lang').querySelector('span').textContent = LANGUAGES[lang];
  $('langs').innerHTML = Object.entries(LANGUAGES).map(([k, name]) => `<button lang="${k}" aria-pressed="${k === lang}">${name}</button>`).join('');
  for (const el of document.querySelectorAll('[data-say]')) el.innerHTML = spell(words[el.dataset.say], phone);
  for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', words[el.dataset.label]);
  $('keys').innerHTML = (phone ? words.keysTouch : words.keys).split('|').map((k) => `<li>${spell(k, false)}</li>`).join('');
}

// ---- the loop ----------------------------------------------------------------------

/** Moves everything on by dt seconds. */
function advance(dt) {
  clock += dt;
  scene.clock = clock;
  reach();
  if (title) {
    hand.push = hand.turn = hand.tip = hand.turned = hand.tipped = 0;
    hand.jump = hand.plant = false;
  }
  const hint = title ? '' : guide.say(j, hand, dt);
  if (!title) narrator.update(j, dt);
  left = Math.min(left + dt, 0.1);
  while (left >= STEP) {
    j.step(hand);
    left -= STEP;
  }
  if (!title) guide.teach(j, dt);
  suit.reach = longing.update(j, dt);
  cam.update(dt, touched || title);
  suit.pose(j, dt);
  dust.update(j, dt);
  dust.jet(j, suit, dt);
  waving += (-wave * 9 - waving * 0.16) * dt;
  wave += waving * dt;
  scene.wave = wave * 0.55;
  scene.byFlag = j.flag.planted && Math.hypot(j.u - j.flag.u, j.v - j.flag.v) < 12;
  hud.say(narrator.over(hint), dt);
  shown.lens = renderer.lens;
  shown.shells = renderer.shells;
  hud.update(dt, shown);
  const can = j.mode === 'moon' && !j.work && j.may;
  if (can !== $('flag').classList.contains('on')) $('flag').classList.toggle('on', can);
  heard.thrust = Math.max(j.thrust, j.mode === 'launch' ? 1 - smooth(0.5, 3, j.since) : 0);
  heard.near = smooth(5 * R, R, j.r);
  heard.effort = clamp(j.mode === 'moon' ? len(j.vel) / 9 : j.thrust * 0.4);
  heard.alone = smooth(6, 40, cam.idle);
  sound.update(dt, heard);
}

function resize() {
  const [w, h] = size(canvas.clientWidth, canvas.clientHeight, devicePixelRatio, phone, pace.scale);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  scene.width = w;
  scene.height = h;
}

function loop(now) {
  running = requestAnimationFrame(loop);
  const { gl } = renderer;
  // Never more than one picture waiting for the card.
  if (fence) {
    const s = gl.clientWaitSync(fence, 0, 0);
    if (s === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(fence);
    fence = null;
  }
  const raw = last ? (now - last) / 1000 : 1 / 60;
  last = now;
  if (raw < 0.25 && document.hasFocus()) pace.frame(raw);
  advance(clamp(raw, 0.001, 0.05));
  resize();
  renderer.frame(scene, Math.min(raw, 0.05));
  fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
}
function go() {
  if (running || !renderer?.ready || document.hidden) return;
  last = 0;
  running = requestAnimationFrame(loop);
}
function stop() {
  cancelAnimationFrame(running);
  running = 0;
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stop();
    letGo();
    sound.sleep();
  } else {
    if (!title) sound.back();
    go();
    if (renderer?.ready) learn();
  }
});
// A page kept whole and shown again, and a window that comes to the front without having been hidden.
addEventListener('pageshow', (e) => {
  if (e.persisted && !title) sound.back();
});
addEventListener('focus', () => {
  if (!title && !document.hidden && sound.ctx?.state !== 'running') sound.back();
});
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); // or it would never come back
  stop();
  fence = null;
  if (renderer) renderer.ready = false;
  $('wait').classList.remove('off');
  $('wait').querySelector('p').textContent = words.gone;
});
canvas.addEventListener('webglcontextrestored', () => build());

const breathe = () => new Promise((ok) => setTimeout(ok, document.hidden ? 0 : 8));
async function build() {
  const gl = context(canvas);
  if (!gl) return fail(words.sorry);
  try {
    const r = new Renderer(gl, ground);
    renderer = r;
    for (const done of r.make()) {
      $('wait').style.setProperty('--done', done);
      await breathe();
      if (gl.isContextLost()) return;
    }
    r.ready = true;
    resize();
    $('wait').classList.add('off');
    $('title').hidden = false;
    go();
    learn();
  } catch (e) {
    console.error(e);
    fail(String(e.message ?? e).slice(0, 300));
  }
}
function fail(text) {
  $('wait').classList.remove('off');
  $('wait').querySelector('p').textContent = text;
}

write();
hear(true);
document.body.classList.toggle('touch', phone);
if (params.has('at')) {
  skip(params.get('at'));
  title = cam.title = shown.title = false;
  $('title').classList.add('off');
  document.body.classList.add('out');
}
build();

/** For the console and for checks: moves the world without waiting for the screen. */
window.onesixth = {
  j, suit, dust, held, hand, pace, skip,
  get cam() { return cam; },
  get renderer() { return renderer; },
  get playing() { return running !== 0; },
  pause: stop,
  play: go,
  begin,
  run(seconds, each) {
    stop();
    for (let t = 0; t < seconds; t += 1 / 60) {
      each?.(t);
      advance(1 / 60);
    }
    resize();
    renderer.frame(scene, 1 / 60);
    return j.mode;
  },
};
