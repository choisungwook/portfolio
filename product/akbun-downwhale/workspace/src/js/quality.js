// How much picture a device gets, and what to do after a page that did not survive it.

/** From the most to the least. A phone starts at the second. */
export const LEVELS = [
  { dots: 3.4e6, dpr: 1.75, samples: 4, shadow: 2048, small: false, patch: 96, levels: 6, flakes: 5200, bloom: 6 },
  { dots: 1.0e6, dpr: 1.75, samples: 4, shadow: 1024, small: true, patch: 64, levels: 7, flakes: 2600, bloom: 5 },
  { dots: 0.62e6, dpr: 1.4, samples: 2, shadow: 1024, small: true, patch: 64, levels: 7, flakes: 1600, bloom: 5 },
  { dots: 0.36e6, dpr: 1, samples: 0, shadow: 512, small: true, patch: 64, levels: 7, flakes: 900, bloom: 4 },
];
export const LAST = LEVELS.length - 1;

/** Dots across and down for a page of w by h: never more than the level allows, however large the screen. */
export function pictureSize(q, w, h, dpr, scale = 1) {
  const fit = Math.min(1, Math.sqrt(q.dots / Math.max(1, w * h * Math.min(dpr, q.dpr) ** 2)));
  const k = Math.min(dpr, q.dpr) * fit * scale;
  return [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))];
}

/** Bytes on the graphics card for the pictures of one frame and the shadows. */
export function pictureBytes(q, w, h) {
  const n = w * h;
  const color = q.small ? 4 : 8;
  const many = q.samples || 1;
  return n * many * (color + 4) + n * color * (1 + 1 / 4 + 1 / 3) + q.shadow ** 2 * 2 * 4;
}

const KEY = 'downwhale.guard';
const WEEK = 7 * 864e5;

/**
 * Safari ends a page that takes too much and loads it again, into the same end. A page that was in front
 * and never said goodbye is one that was ended: the next one starts a level lower.
 */
export class Guard {
  constructor(store, now = () => Date.now()) {
    this.store = store;
    this.now = now;
    this.level = 0;
    this.tired = false; // even the last level did not survive: do not begin again without being asked
    this.at = 0; // when the level was last changed: it is forgotten a week later
  }

  read() {
    try {
      const s = JSON.parse(this.store.getItem(KEY));
      return s && typeof s === 'object' && this.now() - s.at < WEEK ? s : {};
    } catch {
      return {};
    }
  }

  write(front) {
    try {
      this.store.setItem(KEY, JSON.stringify({ level: this.level, front, at: this.at }));
    } catch {
      // No room or no permission: then nothing is remembered.
    }
  }

  /** The level to start at, for a device that would start at `first`. front: whether anybody sees the page. */
  open(first, front = true) {
    const was = this.read();
    const kept = Number.isInteger(was.level) ? was.level : first;
    this.level = Math.min(LAST, Math.max(first, kept + (was.front ? 1 : 0)));
    this.at = was.at && this.level === was.level ? was.at : this.now();
    this.tired = Boolean(was.front) && was.level === LAST;
    this.write(front);
    return this.level;
  }

  lower(front = true) {
    this.level = Math.min(LAST, this.level + 1);
    this.at = this.now();
    this.write(front);
    return this.level;
  }

  /** In front, or put away: a page put away may be ended for reasons of its own. */
  shown(front) {
    this.write(front);
  }
}

export const firstLevel = ({ coarse, width, height }) => (coarse || Math.min(width, height) < 500 ? 1 : 0);
