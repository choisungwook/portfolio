// The little map in the corner: the run from above, the line ridden so far, where that is, and how much is left.

import { DRIFTS, FINISH, KICKERS, PLACES, centre, halfWidth } from './mountain.js';
import { clamp } from './math.js';

export const SIZE = [60, 150];
const TOP = 9, LOW = SIZE[1] - 9; // room for the peak and the harbour
const STEP = 12; // metres between two points of the line

const reach = Array.from({ length: FINISH / 10 }, (_, i) => Math.abs(centre(i * 10)) + Math.min(halfWidth(i * 10), 60)).reduce((a, b) => Math.max(a, b));
/** A place on the map. Across is stretched, or the bends of so long a run would not show. */
export function onMap(x, s) {
  return [SIZE[0] / 2 + clamp(x / reach, -1, 1) * (SIZE[0] / 2 - 3), TOP + clamp(s / FINISH) * (LOW - TOP)];
}
const dots = (list) => list.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

/** How much of the way is left, in per cent. There is always something left until the board stands in the harbour. */
export const left = (s, arrived) => (arrived ? 0 : clamp(Math.ceil((1 - s / FINISH) * 100), 1, 100));

/** Which of the places this is. */
export function placeAt(s) {
  let k = PLACES.length - 1;
  while (k > 0 && s < PLACES[k].s) k--;
  return k;
}

function band(from, to) {
  const at = [];
  for (let s = from; s <= to; s += 10) at.push(s);
  const side = (k) => at.map((s) => onMap(centre(s) + k * halfWidth(s), s));
  return dots([...side(-1), ...side(1).reverse()]);
}

export class RunMap {
  /** say(key, number) gives the words. */
  constructor(el, say) {
    this.el = el;
    this.say = say;
    const ramps = KICKERS.map(([s, k, l]) => onMap(centre(s + l) + k * halfWidth(s + l), s + l));
    const [px, py] = onMap(0, 0), [hx, hy] = onMap(0, FINISH);
    el.querySelector('svg').innerHTML = `<polygon class="run" points="${band(0, FINISH)}"/>`
      + DRIFTS.map(([a, b]) => `<polygon class="deep" points="${band(a, b)}"/>`).join('')
      + ramps.map(([x, y]) => `<path class="ramp" d="M${(x - 3).toFixed(1)} ${(y + 1.6).toFixed(1)}h6l-3 -4z"/>`).join('')
      + `<path class="end" d="M${px - 7} ${py - 1}l7 -7 7 7z"/><path class="end" d="M${hx - 5} ${hy + 8}v-5l5 -4 5 4v5z"/>`
      + '<polyline class="line"/><circle class="me" r="4.2"/>';
    this.line = el.querySelector('.line');
    this.me = el.querySelector('.me');
    this.rest = el.querySelector('b');
    this.name = el.querySelector('span');
    this.clear();
  }

  /** A new ride, or a new language. */
  clear() {
    this.percent = this.place = -1;
    this.points = [];
    this.next = 0;
    this.at = null;
    this.line.setAttribute('points', '');
  }

  /** Once a frame. The page is only touched when something on the map would look different. */
  update(shown, x, s, arrived) {
    if (shown !== this.shown) {
      this.shown = shown;
      this.el.classList.toggle('on', shown);
    }
    if (!shown) return;
    const p = onMap(x, s);
    if (!this.at || Math.hypot(p[0] - this.at[0], p[1] - this.at[1]) > 0.2) {
      this.at = p;
      this.me.setAttribute('transform', `translate(${p[0].toFixed(1)} ${p[1].toFixed(1)})`);
    }
    if (s >= this.next) {
      this.next = s + STEP;
      this.points.push(p);
      this.line.setAttribute('points', dots(this.points));
    }
    const percent = left(s, arrived), place = placeAt(s);
    if (percent !== this.percent) {
      this.percent = percent;
      this.rest.textContent = percent ? this.say('left', percent) : this.say('done');
    }
    if (place !== this.place) {
      this.place = place;
      this.name.textContent = this.say(`place${place}`);
    }
  }
}
