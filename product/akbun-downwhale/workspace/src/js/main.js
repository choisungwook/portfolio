// The evening, from beginning to end: the peak, the ride, the harbour, the lift back up.

import { Body } from './body.js';
import { Camera, Chase, Curtain, homeGoal, liftGoal, titleGoal } from './camera.js';
import { Fingers } from './fingers.js';
import { lightAt } from './light.js';
import { RunMap } from './map.js';
import { FINISH, GRID, LIFT, Mountain, centre, furnish, rampAhead } from './mountain.js';
import { add, clamp, cross, ease, lerp, mad, mix3, mul, norm, reject, smooth, sub } from './math.js';
import { LINES, Narrator } from './narrator.js';
import { Pace } from './pace.js';
import { Picture } from './picture.js';
import { Guard, LEVELS, firstLevel } from './quality.js';
import { Renderer } from './render.js';
import { Ride, STEP } from './ride.js';
import { Rider, gullPose, penguinPose } from './rider.js';
import { Puffs, Tracks } from './snow.js';
import { Sound } from './sound.js';
import { GRABS, trickName } from './tricks.js';
import { Words, drawMark, drawSound } from './ui.js';
import { LANGUAGES, WORDS, pick, spell } from './words.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;
const params = new URLSearchParams(location.search);
const store = (() => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();

const mountain = new Mountain();
const sound = new Sound();
const words = new Words($('word'));
const map = new RunMap($('map'), (key, n) => said(key).replace('$', n));
const rider = new Rider();
const tracks = new Tracks();
const puffs = new Puffs();
const body = new Body(onBody);
const held = new Set();
const fingers = new Fingers();
const pace = new Pace();
const camera = new Camera(mountain);
const chase = new Chase();
const curtain = new Curtain();
const guard = new Guard(store);
const teller = new Narrator((name) => sound.speak(name), subtitle);
const learnVoice = () => sound.learn(LINES.map((l) => l.name));
const happened = { jump: -99, trick: -99, bump: -99 }; // when, on the clock
const moment = { ago: {} }; // what the storyteller sees, the same object in every frame
const flatPenguin = new Float32Array(256);
const flatGull = new Float32Array(256);

let lang = pick(document.documentElement.lang); // chosen in index.html, before any module was here
let things;
let ride;
let state = 'title'; // title, ride, arrived, lift
let since = 0; // seconds in this state
let clock = 0;
let left = 0; // time not yet stepped by the ride
let jumpAsked = false;
let captioned = ''; // what stands under the camera picture
let jumpedAt = -1; // when in this ride the last jump was
let seat = 0;
let shot = 0;
let skip = null; // what to do at the next closed curtain instead of going on with the lift
let shake = 0;
let spout = 0; // seconds the blowhole still blows
let breath = 0;
let now = null;
const learnt = { turn: 0, jump: 0, grab: 0 };
const shown = { ramp: 0, carve: 0, jump: 0, grab: 0 }; // seconds that each lesson has been on the screen
const penguin = { s: 0, d: 0, speed: 0, pos: null, dir: null };

const picture = new Picture({ make: build, guard, hidden: () => document.hidden, now: () => performance.now() / 1000 });

const frame = () => ({ wide: innerWidth > innerHeight, calm });

// ---- where the evening is ----------------------------------------------------

function go(to) {
  state = to;
  document.body.classList.toggle('home', to === 'arrived'); // there is time for the menu again
  since = 0;
}

// ---- words. At most one text at a time lies over the ride: who has to read two reads none. --------------------

const said = (key) => WORDS[lang][key];
const byBody = () => body.live && body.stance.stage === 'ride';
const say = (key, seconds, fill) => words.say(spell(said(key), byBody() ? 2 : coarse ? 1 : 0, fill), seconds);

/** What the storyteller says. The last words stay while they fade. */
function subtitle(name) {
  if (!name) return;
  $('line').textContent = said(`voice.${name}`);
  if (words.lesson) words.hush();
}
/** In every frame, and nowhere else: her words are seen while nothing else is, whoever has something to say. */
const oneText = () => $('line').classList.toggle('on', Boolean(teller.line) && !words.now);

/** All that stands on the page, in the language that is chosen. */
function translate() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-say]')) el.innerHTML = spell(said(el.dataset.say), coarse ? 1 : 0);
  for (const el of document.querySelectorAll('[data-label]')) el.setAttribute('aria-label', said(el.dataset.label));
  $('lang').querySelector('span').textContent = LANGUAGES[lang];
  $('langs').innerHTML = Object.entries(LANGUAGES).map(([k, name]) => `<button lang="${k}" aria-pressed="${k === lang}">${name}</button>`).join('');
  drawSound($('sound'), sound.mode, said(`press.sound${sound.mode}`));
  if (captioned) caption(captioned);
  if (teller.line) subtitle(teller.line);
  map.clear();
}

function menu(open) {
  $('langs').hidden = !open;
  $('lang').setAttribute('aria-expanded', String(open));
}
$('lang').addEventListener('click', () => menu($('langs').hidden));
$('langs').addEventListener('click', (e) => {
  if (!e.target.lang) return;
  lang = pick(e.target.lang);
  try {
    store?.setItem('downwhale.lang', lang);
  } catch {
    // It is only for the next visit.
  }
  menu(false);
  translate();
  if (e.detail) giveBack(e);
  else $('lang').focus(); // the button that was pressed is gone with the old list
});
/** Keys belong to the open list and not to the ride. */
function menuKey(e) {
  if (e.code === 'Escape') {
    menu(false);
    $('lang').focus();
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.code];
  if (!step) return;
  e.preventDefault();
  const list = [...$('langs').children];
  const at = list.indexOf(document.activeElement);
  list.at(at < 0 ? (step > 0 ? 0 : -1) : (at + step) % list.length).focus();
}
document.addEventListener('pointerdown', (e) => {
  if (!$('menu').contains(e.target)) menu(false);
});

/** Everything back at the peak. The picture jumps, so only behind the curtain. */
function atTop() {
  skip = null;
  seat = 0;
  jumpedAt = -1;
  for (const k in happened) happened[k] = -99;
  sound.silence();
  teller.begin();
  ride.reset(2.5);
  ride.yaw = 0.35;
  camera.cut();
  chase.reset(ride.yaw);
  tracks.clear();
  tracks.prints(prints());
  map.clear();
  words.hush();
}

function toTitle() {
  atTop();
  go('title');
  $('title').hidden = false;
  $('title').classList.remove('off');
  document.body.classList.remove('riding', 'dark');
}

/** Up from the lift's end to where the rider stands. */
function prints() {
  const [x, , z] = ride.pos;
  return Array.from({ length: 13 }, (_, i) => {
    const t = 0.75 + i * 0.62;
    const s = i % 2 ? 0.17 : -0.17;
    return [x - t * 0.86 + s * 0.5, z + t * 0.42 + s * 0.86, 2.7 + (i % 3) * 0.12, 0.21];
  });
}

function dropIn() {
  if (state !== 'title' || since < 0.3 || curtain.busy) return;
  sound.start();
  learnVoice(); // now and not before: the first picture does not wait for it
  go('ride');
  menu(false);
  $('title').classList.add('off');
  document.body.classList.add('riding');
  canvas.focus();
  stayAwake();
}

function upAgain() {
  if (state !== 'arrived' || since < 1.2) return;
  curtain.through(() => {
    go('lift');
    sit(0);
    words.hush();
  });
}

function endLift() {
  if (state !== 'lift') return;
  const off = () => {
    atTop();
    learnVoice();
    go('ride');
  };
  if (!curtain.through(off)) skip = off; // it is closing already, for the next place on the way up
}

/** Steering with your body touches nothing, and a phone would switch its screen off. */
async function stayAwake() {
  try {
    if (!document.hidden) await navigator.wakeLock?.request('screen');
  } catch {
    // It is only a wish.
  }
}

// ---- hands, keys and all the rest of you ------------------------------------

const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowDown: 'tuck', KeyS: 'tuck', ShiftLeft: 'brake', ShiftRight: 'brake' };
const JUMP = new Set(['Space', 'ArrowUp', 'KeyW', 'Enter']);
const HOLDS = Object.fromEntries(Object.entries(GRABS).map(([name, g]) => [g.key, name]));

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || $('help').open || !picture.ready) return;
  if (!$('langs').hidden) return menuKey(e);
  if (e.code === 'Tab' || e.code === 'Escape') return;
  if (e.code === 'KeyM') return e.repeat || cycleSound();
  // A button that has the focus keeps its own keys.
  if (document.activeElement?.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space')) return;
  if (KEYS[e.code] || JUMP.has(e.code)) e.preventDefault();
  if (KEYS[e.code]) held.add(KEYS[e.code]);
  if (HOLDS[e.code]) held.add(HOLDS[e.code]); // S is both: a tuck on the snow, a hold in the air
  if (e.repeat) return;
  if (state === 'title') return dropIn();
  if (state === 'arrived') return upAgain();
  if (state === 'lift') return since > 0.8 && JUMP.has(e.code) ? endLift() : undefined;
  if (e.code === 'KeyR') return curtain.through(toTitle);
  if (JUMP.has(e.code)) jumpAsked = true;
});
addEventListener('keyup', (e) => {
  held.delete(KEYS[e.code]);
  held.delete(HOLDS[e.code]);
});
function letGo() {
  held.clear();
  fingers.clear();
}
addEventListener('blur', letGo);
// While the picture is lost the sound sleeps, and `show` wakes it.
for (const what of ['pointerup', 'touchend', 'keydown']) addEventListener(what, () => picture.ready && sound.touched());
// A call or the control centre covers the page without hiding it.
addEventListener('focus', () => picture.ready && sound.ctx && sound.ctx.state !== 'running' && sound.back());
document.addEventListener('visibilitychange', () => {
  guard.shown(!document.hidden);
  letGo();
  if (document.hidden) {
    sound.hush();
    if (picture.ready) picture.renderer.rest(); // a page in the background is ended sooner the more it holds
  } else {
    if (picture.ready) sound.back();
    body.resume();
    if (state !== 'title') {
      stayAwake();
      learnVoice(); // what a lost connection left out
    }
  }
});
addEventListener('pagehide', () => guard.shown(false));
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  guard.shown(true);
  if (picture.ready) sound.back();
});

canvas.addEventListener('pointerdown', (e) => {
  if (!picture.ready || !$('langs').hidden) return; // the first touch beside the open list only shuts it
  if (state === 'title') return dropIn();
  if (state === 'arrived') return upAgain();
  if (state === 'lift') return since > 0.8 && endLift();
  fingers.down(e.pointerId, e.clientX, e.clientY, performance.now(), !ride.grounded);
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => fingers.move(e.pointerId, e.clientX, e.clientY));
canvas.addEventListener('pointerup', (e) => {
  if (fingers.up(e.pointerId, performance.now())) jumpAsked = true;
});
canvas.addEventListener('pointercancel', (e) => fingers.drop(e.pointerId));
// Safari on a phone would zoom the page under two fingers and offer to copy the picture.
for (const what of ['gesturestart', 'contextmenu', 'selectstart']) document.addEventListener(what, (e) => e.preventDefault());

function input() {
  const i = { steer: 0, tuck: 0, brake: 0, jump: jumpAsked, grab: null };
  jumpAsked = false;
  if (held.has('left')) i.steer -= 1;
  if (held.has('right')) i.steer += 1;
  if (held.has('tuck')) i.tuck = 1;
  if (held.has('brake')) i.brake = 1;
  const touch = fingers.steering;
  if (touch) {
    const reach = Math.min(innerWidth, innerHeight) * 0.16;
    i.steer += clamp(touch.dx / reach, -1, 1);
    if (touch.dy > reach * 0.8) i.tuck = 1;
  }
  if (body.live && body.stance.stage === 'ride') {
    const b = body.stance.out;
    i.steer += b.steer;
    i.tuck = Math.max(i.tuck, b.tuck);
    if (b.held > 1.1) i.brake = 1;
    if (!ride.grounded && b.tuck > 0.5) i.grab = 'indy';
  }
  if (!ride.grounded) i.grab = Object.keys(GRABS).find((g) => held.has(g)) ?? fingers.grab(performance.now()) ?? i.grab;
  i.steer = clamp(i.steer, -1, 1);
  return i;
}

function onBody(what) {
  if (what === 'jump') {
    if (state === 'ride') jumpAsked = true;
    else if (state === 'arrived') upAgain();
    else if (state === 'lift' && since > 1) endLift();
  }
  if (what === 'find') caption('camera.find');
  if (what === 'ride') {
    caption('camera.found');
    dropIn();
    setTimeout(() => body.live && caption('camera.on'), 2500);
  }
  if (what === 'ended') {
    cameraOff();
    say('camera.ended', 4);
  }
}
function caption(key) {
  captioned = key;
  $('mirror').querySelector('figcaption').textContent = said(key);
}

// After a click the keys belong to the ride again. Whoever came to a button by keyboard stays on it.
const giveBack = (e) => e.detail > 0 && canvas.focus();
function cameraOff() {
  body.close();
  $('mirror').hidden = true;
}

$('by-body').addEventListener('click', async (e) => {
  sound.start();
  giveBack(e);
  if (body.live) return body.stance.stage === 'ride' ? dropIn() : undefined;
  say('camera.opening', 8);
  try {
    await body.open($('mirror'));
    words.hush();
    $('mirror').hidden = false;
    caption('camera.leave');
  } catch {
    say('camera.none', 5);
    canvas.focus();
  }
});
$('start').addEventListener('click', dropIn);
$('camera-off').addEventListener('click', () => {
  cameraOff();
  canvas.focus();
});
$('help-open').addEventListener('click', (e) => {
  $('help').showModal();
  $('help').scrollTop = 0; // the button at its end has the focus, and would pull it down
  $('help').addEventListener('close', () => giveBack(e), { once: true });
});
$('sound').addEventListener('click', (e) => {
  cycleSound();
  giveBack(e);
});
function cycleSound() {
  sound.start();
  sound.setMode((sound.mode + 2) % 3);
  if (sound.mode === 2) sound.renew(); // whoever hears nothing presses here
  drawSound($('sound'), sound.mode, said(`press.sound${sound.mode}`));
  say(`sound${sound.mode}`, 1.4);
}

let moved = 0;
addEventListener('pointermove', () => (moved = performance.now()));

// ---- what happens on the way -------------------------------------------------

function onRide(what, how, more) {
  if (what === 'jump') {
    sound.jump();
    puffs.burst(ride.pos, ride.vel, ride.normal, 36, 1.7);
    jumpedAt = since;
    if (++learnt.jump < 3 && !teller.line) say('jumped', 0.6);
  }
  if (what === 'land') {
    fingers.land();
    if (more.air > 0.16) {
      sound.land(how + more.air * 2);
      rider.thump(how + more.air * 3);
      chase.thump(how + more.air * 2);
      puffs.burst(ride.pos, ride.vel, ride.normal, Math.round(clamp(how * 9, 8, 90)), 1 + how * 0.35);
      shake = Math.max(shake, clamp(how / 14));
    }
    if (more.grab) learnt.grab++;
    const name = more.air > 0.35 && trickName(more.halfTurns, more.grab);
    if (more.air > 0.5) happened[name && more.clean ? 'trick' : 'jump'] = clock;
    if (name && !teller.line) more.clean ? words.say(name, 1.1) : say('almost', 1.1, name);
    if (name && more.clean) spout = 0.7;
  }
  if (what === 'bump') {
    sound.bump(how);
    if (more.tree) happened.bump = clock; // the storyteller speaks of a tree, and rocks are none
    shake = 1;
    puffs.burst(add(ride.pos, [0, 0.7, 0]), mul(ride.vel, 0.4), [0, 1, 0], 90, 3);
  }
  if (what === 'arrive') {
    go('arrived');
    sound.bell();
  }
}

/**
 * Short lessons. Each is for a few seconds only, and none while the storyteller speaks or a trick is named. The
 * ramps ask for a jump until there were three, or until it is clear that nobody wants one.
 */
function teach(i, dt) {
  if (Math.abs(i.steer) > 0.4 && ride.grounded) learnt.turn += dt;
  if (body.gone) return say('away', 0.4);
  if (teller.line || (words.now && !words.lesson)) return;
  const lesson = (key, seconds = 0.3) => {
    say(key, seconds);
    words.lesson = true;
    if (key in shown) shown[key] += dt;
  };
  const t = since;
  const lately = jumpedAt >= 0 && t - jumpedAt < 9;
  const lip = rampAhead(ride.pos[0], ride.s) / Math.max(ride.speed, 6); // seconds to the next ramp
  if (ride.grounded && lip > 0.1 && lip < 1.9 && !lately && learnt.jump < 3 && shown.ramp < 5) lesson('ramp');
  else if (t > 1 && t < 12 && learnt.turn < 0.8 && shown.carve < 3) lesson('carve');
  else if (ride.still > 0.3 && !lately && learnt.jump < 3 && shown.jump < 3) lesson('jump');
  else if (ride.still > 0.3 && learnt.jump > 1 && !learnt.grab && shown.grab < 4) lesson('grab');
}

function tell(dt) {
  for (const k in happened) moment.ago[k] = clock - happened[k];
  teller.update(Object.assign(moment, { state, since, s: ride.s, still: ride.still, penguin: Boolean(penguin.pos) && penguin.speed > 4 }), dt, Boolean(words.now) && !words.lesson);
}

function company(dt) {
  // A penguin slides along through the field, a little ahead and to the side.
  const s = ride.s;
  if (state === 'ride' && s > 600 && s < 842) {
    if (!penguin.pos) Object.assign(penguin, { s: 634, d: -13, speed: 0 });
    const leave = smooth(770, 825, s);
    const want = s < 618 ? 0 : clamp(ride.speed + (s + 13 - penguin.s) * 0.7, 0, 31);
    penguin.speed += (want - penguin.speed) * ease(3, dt);
    penguin.s += penguin.speed * dt;
    const to = -7.5 + Math.sin(clock * 0.6) * 2.2 - leave * 70;
    penguin.d += (to - penguin.d) * ease(1.1, dt);
    const x = centre(penguin.s) + penguin.d + (ride.pos[0] - centre(s)) * 0.55 * (1 - leave);
    const p = [x, mountain.height(x, -penguin.s), -penguin.s];
    const dir = penguin.pos ? norm(add(sub(p, penguin.pos), [0, 0, -0.001])) : [0, 0, -1];
    penguin.dir = penguin.dir ? norm(mix3(penguin.dir, dir, ease(8, dt))) : dir;
    penguin.pos = p;
    penguinPose(flatPenguin, p, penguin.dir, mountain.normal(p[0], p[2]), clock, penguin.speed);
    if (penguin.speed > 3 && Math.random() < dt * 34) puffs.add(add(p, [0, 0.05, 0]), [Math.random() - 0.5, 1, 0], 0.1, 0.5, 0.3);
  } else penguin.pos = penguin.dir = null;
}

/** Warm air from the mouth in the cold, and a fountain for a trick that worked. */
function steam(dt) {
  breath += dt;
  if (ride.speed < 9 && breath > 2.6) breath = 0;
  if (breath < 0.45 && Math.random() < dt * 40) {
    const { nose, toe } = rider.board;
    puffs.add(rider.mouth, add(mul(add(toe, mul(nose, 0.6)), 0.7), [0, 0.35, 0]), 0.035, 1.1, 0.14, 4);
  }
  if (spout <= 0) return;
  spout -= dt;
  for (let n = 0; n < dt * 150; n++) {
    const a = Math.random() * 6.283, k = 0.25 + Math.random() * 0.5;
    puffs.add(rider.spout, add(mul(ride.vel, 0.92), [Math.cos(a) * k, 3.6 + Math.random() * 1.6, Math.sin(a) * k]), 0.035 + Math.random() * 0.04, 0.8, 0.55);
  }
}

/** Somebody is at home. */
function smoke(dt, s) {
  if (s < 1100) return;
  for (const h of things.village.houses) {
    if (Math.abs(-h.z - s - 40) > 110 || Math.random() > dt * 2.4) continue;
    const c = Math.cos(h.yaw), n = Math.sin(h.yaw);
    const x = 1.5 * h.size, z = -1.6 * h.size;
    puffs.add([h.x + c * x + n * z, h.y + (h.kind === 1 ? 7.6 : 11) * h.size, h.z - n * x + c * z], [0.1, 0.9, 0], 0.5, 6, 0.13, 5.6);
  }
}

/** The gull crosses once, over your head, where the wood begins. */
function gull() {
  const k = (ride.s - 945) / 200;
  if (state !== 'ride' || k < 0 || k > 1) return null;
  const at = (q) => {
    const u = ride.s + lerp(-9, 46, q);
    return [centre(u) + Math.sin(q * 5) * 7 + (q > 0.7 ? (q - 0.7) * 60 : 0), mountain.height(centre(u), -u) + 4.6 + smooth(0.55, 1, q) * 16 + Math.sin(q * 9) * 0.5, -u];
  };
  gullPose(flatGull, at(k), sub(at(k + 0.02), at(k - 0.02)), clock, 0.45 + 0.55 * (Math.sin(clock * 0.9) > -0.2 ? 1 : 0.1));
  return flatGull;
}

// ---- one step of the world ---------------------------------------------------

const forwardOf = (yaw, n) => norm(reject([Math.sin(yaw), 0, -Math.cos(yaw)], n));

function advance(dt) {
  clock += dt;
  since += dt;
  shake *= Math.exp(-5 * dt);
  const fade = curtain.update(dt);
  const i = input();
  if (state === 'ride') {
    const jump = i.jump;
    left += dt;
    let first = true;
    while (left >= STEP) {
      left -= STEP;
      ride.step({ ...i, jump: jump && first });
      first = false;
      if (state !== 'ride') break;
    }
    if (first && jump) jumpAsked = true; // no step fitted into this frame
    teach(i, dt);
    if ((ride.grounded || ride.airTime < 0.09) && ride.speed > 0.4) { // a hop over a ripple leaves no gap
      const slide = Math.abs(Math.sin(ride.spin)) * 0.7;
      const edge = Math.abs(ride.lean);
      const f = norm(ride.vel);
      const at = mad(ride.pos, cross(f, ride.normal), ride.lean * 0.1);
      tracks.cut(at, f, 0.15 - edge * 0.05 + ride.spray * 0.13 + slide * 0.5 + i.brake * 0.45, clamp(0.55 + edge * 0.4 + ride.spray * 0.2));
      if (ride.speed > 3) puffs.spray(ride, clamp(ride.spray * 0.95 + ride.speed * 0.003), ride.lean, dt);
    } else tracks.lift();
  }
  if (state === 'arrived') {
    if (since > 2 && since < 60 && !teller.line) {
      if (ride.best && since < 7) say('best', 0.3, trickName(ride.best.halfTurns, ride.best.grab));
      else say('again', 0.3);
      words.lesson = true;
    }
    if (since > 60) upAgain();
  }
  company(dt);
  tell(dt);
  map.update(state === 'ride' || state === 'arrived', ride.pos[0], ride.s, state === 'arrived');

  let view;
  if (state === 'lift') view = lift(dt);
  else {
    // The board is drawn where it is between two steps of the ride, or it would tremble against the picture.
    const pos = state === 'ride' ? mad(ride.pos, ride.vel, left) : ride.pos;
    const f = forwardOf(ride.yaw + ride.spin, ride.grounded ? ride.normal : norm(add(ride.normal, [0, 0.6, 0])));
    const stand = state === 'title' ? 1 : state === 'arrived' ? smooth(0.2, 1.5, since) : 1 - smooth(0.1, 1.1, since);
    rider.pose({
      pos, up: ride.normal, forward: f, vel: ride.vel, lean: ride.lean, crouch: ride.crouch, load: ride.load, grab: ride.grab,
      rise: ride.rise, landIn: ride.landIn, still: state === 'ride' ? ride.still : 0,
      air: ride.grounded ? 0 : clamp(ride.airTime * 5), wobble: ride.wobble, stand,
      cheer: state === 'arrived' ? smooth(0.5, 0.9, since) * (1 - smooth(2.6, 3.4, since)) : 0,
    }, dt);
    const goal = state === 'title' ? titleGoal(ride.yaw, clock, frame()) : state === 'arrived' ? homeGoal(ride.yaw, since) : chase.goal(ride, mountain, frame(), dt);
    view = { ...camera.update(goal, pos, ride.vel, dt), s: ride.s };
  }
  steam(dt);
  smoke(dt, view.s);
  puffs.update(dt);

  // Held by hand: hardly at rest, more at speed, and a knock for a landing.
  const v = state === 'ride' ? clamp(ride.speed / 30) : 0;
  const jolt = calm ? 0 : shake * 0.05;
  const hand = calm ? 0 : 0.004 + v * v * 0.02 * (ride.grounded ? 1 : 0.3);
  view.eye = add(view.eye, [
    Math.sin(clock * 61) * jolt + (Math.sin(clock * 9.1) + Math.sin(clock * 14.7 + 1)) * hand,
    Math.sin(clock * 53) * jolt + (Math.sin(clock * 11.3 + 2) + Math.sin(clock * 17.9)) * hand, 0,
  ]);
  oneText();
  now = { ...view, fade };
  return now;
}

// The harbour at dusk, the wood's edge, the cloud, and the light above it.
const SHOTS = [
  { s: 1215, eye: [3.8, 0.7, 4.6] }, { s: 790, eye: [-4.4, 1.3, 4.6] }, { s: 440, eye: [3.2, -0.3, 5.4] }, { s: 215, eye: [-3.6, 1.0, 5.2] },
];
const SHOT = 7.5;
function sit(k) {
  shot = k;
  seat = (SHOTS[k].s - LIFT.top) / LIFT.step;
  camera.cut();
}
function lift(dt) {
  const t = since - shot * SHOT;
  if (t > SHOT - 0.5 && !curtain.busy) {
    if (shot === SHOTS.length - 1) endLift();
    else
      curtain.through(() => {
        if (skip) return skip();
        sit(shot + 1);
        since = shot * SHOT;
      });
  }
  if (since > 4.5 && since < 9 && !teller.line) {
    say('lift', 0.3);
    words.lesson = true;
  }
  const speed = 4.2;
  seat = Math.max(0, seat - (dt * speed) / LIFT.step);
  const { renderer } = picture;
  const p = renderer.onRope(seat, -1);
  const along = norm(sub(renderer.onRope(Math.max(0, seat - 0.04), -1), p));
  const flat = norm([along[0], 0, along[2]]);
  // Hips on the seat; the rider's left is to the left of the way we go.
  const pos = add(add(p, mul(flat, -0.12)), [0, -2.42, 0]);
  const vel = mul(along, speed);
  rider.pose({ pos, up: [0, 1, 0], forward: mul(cross(flat, [0, 1, 0]), -1), vel, lean: 0, crouch: 0, air: 0, stand: 0, sit: 1 }, dt);
  const goal = liftGoal(shot, SHOTS[shot].eye, flat, (calm ? 0 : t / SHOT - 0.5) * 0.5);
  return { ...camera.update(goal, pos, vel, dt), s: -p[2] };
}

function render() {
  const v = now;
  const light = lightAt(v.s, v.eye[1]);
  document.body.classList.toggle('dark', light.night > 0.4);
  picture.renderer.frame({
    ...v, light, time: clock, rider, penguin: penguin.pos ? flatPenguin : null, gull: gull(), tracks, puffs,
    seat: state === 'lift' ? seat : null, look0: rider.origin,
  });
  const riding = state === 'ride';
  sound.update({
    speed: riding ? ride.speed : state === 'lift' ? 4 : 0, spray: riding ? ride.spray : 0,
    grounded: riding && ride.grounded, high: state === 'lift' ? 0.6 : 1 - smooth(250, 1000, ride.s), calm: !riding || ride.still > 0.5,
  });
}

// ---- the picture, and what to do without it ------------------------------------

let then = 0;
function tick(t) {
  requestAnimationFrame(tick);
  const raw = (t - then) / 1000;
  then = t;
  if (paused || !picture.ready) return;
  const dt = clamp(raw, 0.001, 0.05);
  body.update(t);
  if (body.live) body.mirror($('mirror').querySelector('canvas').getContext('2d'));
  advance(dt);
  render();
  words.update(t);
  document.body.classList.toggle('idle', t - moved > 2500);
  // A window out of sight is held back by the browser, which says nothing about this computer.
  if (raw < (document.hasFocus() ? 1 : 0.1)) picture.renderer.scale = pace.frame(raw);
}
let paused = false;

const breathe = () => new Promise((r) => setTimeout(r));
const wait = {
  say: (text) => ($('wait').querySelector('p').textContent = text),
  bar: (v) => $('wait').querySelector('i').style.setProperty('--done', `${Math.round(v * 100)}%`),
  stop(text) {
    this.say(text);
    $('wait').querySelector('i').hidden = true;
    $('wait').classList.remove('off');
  },
};

const asked = Number(params.get('level') ?? NaN); // to look at one level: ?level=2. It is not remembered.

/** Make all that lives on the graphics card. From 0.6 to 1 of the bar. */
async function build(alive) {
  const renderer = new Renderer(canvas, LEVELS[asked] ?? LEVELS[guard.level]);
  let k = 0;
  for (const slow of renderer.build(mountain, things)) {
    wait.bar(0.6 + Math.min(0.4, ++k * 0.03));
    await (slow ? new Promise((r) => setTimeout(r, 30)) : breathe());
    if (!alive()) return null;
  }
  renderer.scale = pace.scale;
  return renderer;
}

/** From here on the evening runs, the first time and after every loss. */
async function show() {
  try {
    if (!(await picture.raise())) return;
  } catch (e) {
    return fail(e);
  }
  if (!now) {
    advance(1 / 60);
    // For looking at one place without riding there: ?s=1100
    if (params.has('s')) jumpTo(Number(params.get('s')));
    then = performance.now();
    requestAnimationFrame(tick);
  }
  $('sound').hidden = $('menu').hidden = false;
  $('wait').classList.add('off');
  if (!document.hidden) sound.back();
}

// The browser may take the picture away. The ride is kept, and goes on in a lighter one. Never load the page
// again from here: what failed would fail again, for ever.
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  picture.lose();
  letGo();
  sound.hush();
  wait.bar(0.6);
  wait.say(said('lost'));
  $('wait').classList.remove('off');
  if (picture.hopeless) wait.stop(said('hopeless'));
});
canvas.addEventListener('webglcontextrestored', () => {
  picture.back();
  if (ride) show(); // else the mountain is still being made, and begin() comes to it
});
function fail(e) {
  console.error(e);
  wait.stop(`${said('sorry')} (${e.message.split('\n')[0]})`);
}

async function begin() {
  drawMark($('mark'));
  document.body.classList.toggle('touch', coarse);
  translate();
  guard.open(firstLevel({ coarse, width: innerWidth, height: innerHeight }), !document.hidden);
  if (guard.tired) {
    wait.say(said('tired'));
    await new Promise((r) => {
      addEventListener('pointerup', r, { once: true });
      addEventListener('keydown', r, { once: true });
    });
    wait.say(said('wait'));
  }
  await breathe();
  while (!mountain.bake(120)) {
    wait.bar((mountain.rows / GRID.ns) * 0.6);
    await breathe();
  }
  things = furnish(mountain);
  ride = new Ride(mountain, onRide);
  toTitle();
  Object.assign(window, {
    downwhale: {
      ride, held, body, learnt, sound, teller, camera, curtain, guard, pace, picture, jumpTo, dropIn, upAgain,
      get renderer() { return picture.renderer; },
      get state() { return state; },
      get view() { return now; },
      pause: (on = true) => (paused = on),
      jump: () => (jumpAsked = true),
      /** Ride on by itself for a while, without waiting for the screen. */
      run(seconds, fps = 60) {
        for (let t = 0; t < seconds; t += 1 / fps) advance(1 / fps);
        render();
        return { state, s: Math.round(ride.s), speed: +ride.speed.toFixed(1) };
      },
    },
  });
  await show();
}

function jumpTo(s) {
  if (state === 'title') {
    since = 1;
    dropIn();
  }
  since = 60;
  ride.reset(clamp(s, 0, FINISH - 60));
  ride.vel = mul(forwardOf(ride.yaw, ride.normal), 16);
  camera.cut();
  chase.reset(ride.yaw);
  tracks.clear();
  map.clear();
}

begin();
