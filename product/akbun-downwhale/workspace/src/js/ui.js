// Words and drawings that lie over the picture.

/** The name in two lines, thick and round, with a fluke that goes under behind the first. */
export function drawMark(svg) {
  const down = ['M10 12V92C66 92 66 12 10 12Z', 'M112 12a40 40 0 1 0 .1 0Z', 'M176 12L196 92 219 34 242 92 262 12', 'M294 92V12L350 92V12'];
  const w = 'M6 122L28 202 53 144 78 202 100 122';
  const hale = ['M132 122V202M188 122V202M132 162H188', 'M216 202L250 122 284 202M229 176H271', 'M314 122V202H358', 'M434 122H388V202H434M388 162H426'];
  const fluke = 'M408 98C407 74 404 64 396 56 382 56 368 46 362 24 380 20 400 28 408 42 416 28 436 20 454 24 448 46 434 56 420 56 412 64 409 74 408 98Z';
  const line = (list) => list.map((d) => `<path d="${d}"/>`).join('');
  svg.innerHTML = `<g fill="none" stroke="currentColor" stroke-width="18" stroke-linejoin="round" stroke-linecap="round">${line(down)}${line(hale)}<path class="w" d="${w}"/></g><path class="fluke" transform="translate(12 -4)" d="${fluke}"/>`;
}

const NOTE = '<path d="M9 18V5l11-2v13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="6.2" cy="18" r="2.8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.2" cy="16" r="2.8" fill="none" stroke="currentColor" stroke-width="2"/>';
const WAVE = '<path d="M3 9.5v5h4l5 4v-13l-5 4zM15.5 9a4.5 4.5 0 0 1 0 6M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
const CUT = '<path d="M3 9.5v5h4l5 4v-13l-5 4zM16 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
export function drawSound(button, mode) {
  button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${[CUT, WAVE, NOTE][mode]}</svg>`;
  button.setAttribute('aria-label', ['Silent. Press for music and wind.', 'Wind and snow only. Press for silence.', 'Music and wind. Press for wind and snow only.'][mode]);
}

/** One line at a time, near the top. */
export class Words {
  constructor(el) {
    this.el = el;
    this.now = '';
    this.until = 0;
    this.lesson = false; // what is said now may give way to something new
  }
  say(html, seconds = Infinity, at = performance.now()) {
    this.lesson = false;
    if (html !== this.now) {
      this.now = html;
      this.el.innerHTML = html;
    }
    this.el.classList.add('on');
    this.until = at + seconds * 1000;
  }
  hush() {
    this.now = '';
    this.until = 0;
    this.el.classList.remove('on');
  }
  update(at) {
    if (this.now && at > this.until) this.hush();
  }
}
