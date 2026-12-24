// Everything written over the picture: the way to go, the law of gravity, one sentence at a time.

import { R, REAL, RING, toSphere } from './ground.js';
import { gravity } from './journey.js';
import { clamp, dot, ease, len, smooth, sub, vec } from './math.js';
import { spell } from './words.js';

const $ = (id) => document.getElementById(id);
const D = vec(), P = vec(), at = [0, 0, 0];
const ns = 'http://www.w3.org/2000/svg';
const CURVE = { w: 150, h: 62, from: 3.4 };

export class Hud {
  constructor(words, touch) {
    this.w = words;
    this.touch = touch;
    this.line = $('line');
    this.way = $('way');
    this.arrow = $('way').querySelector('i');
    this.halo = $('halo');
    this.law = $('law');
    this.cells = { r: $('law-r'), g: $('law-g'), note: $('law-note') };
    this.said = '';
    this.wait = 0;
    this.lx = this.ly = this.wx = this.wy = null;
    this.turn = 0;
    this.slow = 0;
    this.mode = '';
    this.tags = [];
    this.curve();
  }

  /** The pull against the distance, once, as a path that draws itself. */
  curve() {
    const s = $('law-curve'), p = document.createElementNS(ns, 'path'), { w, h, from } = CURVE;
    let d = '';
    for (let i = 0; i <= 48; i++) {
      const r = 1 + ((from - 1) * i) / 48;
      d += `${i ? 'L' : 'M'}${((1 - (r - 1) / (from - 1)) * w).toFixed(1)} ${(h - h / (r * r)).toFixed(1)}`;
    }
    p.setAttribute('d', d);
    p.setAttribute('pathLength', '1');
    s.append(p);
    this.path = p;
    this.dot = document.createElementNS(ns, 'circle');
    this.dot.setAttribute('r', '3.2');
    s.append(this.dot);
  }

  /** Another language: what is on the screen is said again in it. */
  translate(words) {
    this.w = words;
    this.said = null;
    this.slow = 0;
  }

  /** One sentence at a time, and a breath between two of them. */
  say(key, dt) {
    if (key !== this.said) {
      this.line.classList.remove('on');
      this.wait += dt;
      if (this.wait > 0.45) {
        this.said = key;
        this.wait = 0;
        if (key) {
          this.line.classList.toggle('voice', key.startsWith('voice.'));
          this.line.innerHTML = spell(this.w[key], this.touch);
          this.line.classList.add('on');
        }
      }
    } else this.wait = 0;
  }

  /** Writes where p (from the eye) falls on the page: x, y in pixels, and whether it lies ahead. */
  project(p, cam, lens, w, h) {
    const x = dot(p, cam.x), y = dot(p, cam.y), z = -dot(p, cam.z);
    at[2] = z > 0 ? 1 : 0;
    const k = 1 / Math.max(1e-3, Math.abs(z));
    at[0] = (0.5 + (0.5 * x * k) / lens[0]) * w;
    at[1] = (0.5 - (0.5 * y * k) / lens[1]) * h;
    return at;
  }

  update(dt, { j, cam, lens, lesson, title, shells }) {
    const w = innerWidth, h = innerHeight;
    this.numbers(shells, cam, lens, w, h);
    this.guide(dt, j, cam, lens, w, h, title);
    this.gravity(dt, j, cam, lens, lesson, w, h);
  }

  /** The pull on each shell, written beside its line. */
  numbers(shells, cam, lens, w, h) {
    for (let i = 0; i < shells.length; i++) {
      const s = shells[i];
      if (!this.tags[i]) {
        this.tags[i] = document.createElement('span');
        this.tags[i].textContent = s.g.toFixed(1);
        $('shells').append(this.tags[i]);
      }
      const [x, y, ahead] = this.project(s.at, cam, lens, w, h), tag = this.tags[i];
      const seen = ahead && s.glow > 0.02 && x > 8 && y > 8 && x < w - 40 && y < h - 20 ? (s.glow * 0.8).toFixed(2) : '0';
      if (seen !== tag.style.opacity) tag.style.opacity = seen;
      if (seen !== '0') tag.style.transform = `translate(${(x + 7).toFixed(1)}px,${(y - 16).toFixed(1)}px)`;
    }
  }

  /** A ring around the goal while it is in view, and an arrow at the edge while it is not. */
  guide(dt, j, cam, lens, w, h, title) {
    const goal = title ? '' : j.mode === 'drift' ? 'moon' : j.mode === 'moon' && j.ring > RING.r && (j.flag.planted || j.strides > 3) ? 'ring' : '';
    this.way.classList.toggle('on', goal !== '');
    this.halo.classList.toggle('on', goal === 'moon');
    if (!goal) return;
    let size = 12;
    if (goal === 'moon') {
      sub(D, D, D);
      sub(D, D, cam.eye);
      const far = len(D);
      size = (Math.tan(Math.asin(clamp(R / far, 0, 0.98))) / lens[1]) * 0.5 * h;
    } else {
      toSphere(P, RING.u, RING.v, R + 7);
      sub(D, P, cam.eye);
    }
    const [x, y, ahead] = this.project(D, cam, lens, w, h);
    const inset = 70, ex = w / 2 - inset, ey = h / 2 - inset - 24, dx = x - w / 2, dy = y - h / 2;
    const shown = ahead && Math.abs(dx) < ex && Math.abs(dy) < ey;
    let tx = x, ty = y, turn = Math.PI / 2;
    if (shown) {
      ty = y + (goal === 'moon' ? Math.min(size + 22, h - 70 - y) : -46);
      if (goal === 'ring') turn = Math.PI / 2;
    } else {
      // Behind, the picture is upside down: go round, never through.
      // On the ground the way is only left or right. Below, the hints have their place.
      const a = goal === 'ring' ? (dx < 0 ? Math.PI : 0) : Math.atan2(dy, dx);
      const c = Math.cos(a), s = Math.sin(a), k = Math.min(ex / Math.max(1e-4, Math.abs(c)), (s > 0 ? h * 0.2 : ey) / Math.max(1e-4, Math.abs(s)));
      tx = w / 2 + c * k;
      ty = h / 2 + s * k;
      turn = a;
    }
    if (goal !== this.mode) {
      this.mode = goal;
      this.wx = null;
      this.way.style.opacity = '';
    }
    const k = this.wx === null ? 1 : ease(9, dt);
    this.wx = this.wx === null ? tx : this.wx + (tx - this.wx) * k;
    this.wy = this.wy === null || k === 1 ? ty : this.wy + (ty - this.wy) * k;
    let by = (turn - this.turn) % (Math.PI * 2);
    if (by > Math.PI) by -= Math.PI * 2;
    if (by < -Math.PI) by += Math.PI * 2;
    this.turn += by * k;
    this.way.style.transform = `translate(${this.wx.toFixed(1)}px,${this.wy.toFixed(1)}px)`;
    this.arrow.style.transform = `rotate(${this.turn.toFixed(3)}rad)`;
    this.way.classList.toggle('seen', Boolean(shown) && goal === 'moon');
    if (goal === 'moon') {
      const plain = shown && size > h * 0.16; // no need to point at what fills the picture
      this.halo.style.opacity = shown && !plain ? '' : '0';
      this.way.style.opacity = plain ? '0' : '';
      this.halo.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      this.halo.style.setProperty('--r', `${(size + 9).toFixed(1)}px`);
    }
    this.slow -= dt;
    if (this.slow < 0) {
      this.slow = 0.2;
      const far = goal === 'moon' ? `${Math.round(((len(j.pos) - R) * REAL) / 1e4) * 10} km` : `${Math.round(j.ring)} m`;
      this.way.querySelector('b').textContent = this.w[goal];
      this.way.querySelector('span').textContent = far.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    }
  }

  gravity(dt, j, cam, lens, lesson, w, h) {
    const l = lesson.law;
    this.law.style.opacity = l < 0.02 ? 0 : l.toFixed(3);
    this.law.style.visibility = l < 0.02 ? 'hidden' : 'visible';
    if (l < 0.02) {
      this.lx = null;
      return;
    }
    // Out in space at the left, where it hides neither the Moon nor the way; then beside the traveller. Above on a
    // narrow page.
    sub(D, j.pos, cam.eye);
    const [x, y] = this.project(D, cam, lens, w, h), narrow = w < 700 && h > w, away = j.mode === 'drift';
    const tx = narrow ? w * 0.5 - 118 : away ? Math.max(24, w * 0.055) : clamp(x + w * 0.09 + 40, w * 0.52, w - 330), ty = narrow ? Math.max(76, h * 0.13) : away ? Math.max(76, h * 0.14) : clamp(y - h * 0.24, 80, Math.max(80, h - 470));
    const k = this.lx === null ? 1 : ease(1.6, dt);
    this.lx = this.lx === null ? tx : this.lx + (tx - this.lx) * k;
    this.ly = k === 1 ? ty : this.ly + (ty - this.ly) * k;
    this.law.style.transform = `translate(${this.lx.toFixed(1)}px,${this.ly.toFixed(1)}px)`;
    for (let i = 0; i < 4; i++) this.law.style.setProperty(`--d${i}`, `${(100 - 100 * smooth(i * 0.2, i * 0.2 + 0.36, lesson.draw)).toFixed(1)}%`);
    this.path.style.strokeDashoffset = (1 - smooth(0.35, 1, lesson.draw)).toFixed(3);
    const r = j.r / R, { w: cw, h: ch, from } = CURVE;
    this.dot.setAttribute('cx', (clamp(1 - (r - 1) / (from - 1)) * cw).toFixed(1));
    this.dot.setAttribute('cy', (ch - ch / (r * r)).toFixed(1));
    this.dot.style.opacity = r < from ? smooth(0.6, 1, lesson.draw) : 0;
    const km = `${Math.round((j.r * REAL) / 1000)}`.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    if (km !== this.km) this.cells.r.textContent = this.km = km;
    const pull = gravity(j.r), g = pull.toFixed(pull < 0.1 ? 3 : 2);
    if (g !== this.g) this.cells.g.textContent = this.g = g;
    this.cells.note.classList.toggle('on', j.mode === 'moon');
  }
}
