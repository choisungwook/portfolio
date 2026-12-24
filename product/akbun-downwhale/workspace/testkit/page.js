// As much of a browser as main.js asks for. Frames come only when they are called for, so a test decides
// what happens between them.

import { card } from './card.js';

function element(id = '') {
  const heard = {};
  const names = new Set();
  const inner = {};
  return {
    id, hidden: false, innerHTML: '', textContent: '', open: false, clientWidth: 390, clientHeight: 844, tagName: 'DIV',
    style: { setProperty() {} },
    classList: { add: (n) => names.add(n), remove: (n) => names.delete(n), toggle: (n, on) => (on ? names.add(n) : names.delete(n)), contains: (n) => names.has(n) },
    addEventListener: (what, f) => {
      heard[what] ??= [];
      heard[what].push(f);
    },
    fire: (what, e = {}) => (heard[what] ?? []).forEach((f) => void f({ preventDefault() {}, detail: 1, ...e })),
    querySelector: (q) => (inner[q] ??= element(q)),
    contains: () => false, querySelectorAll: () => [], children: [],
    append() {}, focus() {}, setAttribute() {}, setPointerCapture() {}, showModal() {},
  };
}

/** Sets up the page and starts main.js in it. `memory` is what localStorage holds. */
export async function openPage({ hidden = false, memory = {}, query = '', audio } = {}) {
  const graphics = card();
  const parts = {};
  const $ = (id) => (parts[id] ??= element(id));
  $('view').getContext = () => graphics.gl;
  $('langs').hidden = true; // as in index.html
  const win = element('window');
  const doc = Object.assign(element('document'), {
    hidden, body: element('body'), documentElement: { lang: 'en' }, activeElement: null, getElementById: $, hasFocus: () => true,
  });
  const waiting = [];
  const kept = new Map(Object.entries(memory));
  const put = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  put('document', doc);
  put('location', { search: query, reload: () => { throw new Error('the page loaded itself again'); } });
  put('localStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  put('matchMedia', (q) => ({ matches: q.includes('coarse') }));
  put('navigator', {});
  put('innerWidth', 390);
  put('innerHeight', 844);
  put('devicePixelRatio', 3);
  put('addEventListener', win.addEventListener);
  put('requestAnimationFrame', (f) => waiting.push(f));
  let t = 1000;
  put('performance', { now: () => t });
  put('window', globalThis);
  put('AudioContext', audio);
  delete globalThis.downwhale;
  await import(`../src/js/main.js?${Math.random()}`);

  const page = {
    $, win, doc, kept, graphics,
    get game() { return globalThis.downwhale; },
    get waiting() { return !$('wait').classList.contains('off'); },
    /** Let what the page does by itself go on until `done` or for two seconds. */
    async until(done) {
      for (let i = 0; i < 2000 && !done(); i++) await new Promise((r) => setTimeout(r, 1));
      if (!done()) throw new Error(`still waiting for: ${done}`);
    },
    /** Show frames, `each` after every one. */
    frames(n, each = () => {}) {
      for (let i = 0; i < n; i++) {
        t += 1000 / 60;
        for (const f of waiting.splice(0)) f(t);
        each(i);
      }
    },
    key(code) {
      win.fire('keydown', { code });
      win.fire('keyup', { code });
    },
    look(on) {
      doc.hidden = !on;
      doc.fire('visibilitychange');
    },
    lose() {
      graphics.state.lost = true;
      $('view').fire('webglcontextlost');
    },
    giveBack() {
      graphics.state.lost = false;
      $('view').fire('webglcontextrestored');
    },
  };
  return page;
}

export const ready = (p) => p.until(() => p.game?.picture.ready && !p.waiting);
