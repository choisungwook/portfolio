// Keeps the ride smooth: an even beat, then a little less resolution, then a simpler picture, and at last a full stop.
import { lerp } from './math.js';
import T from '../design/tokens.json' with { type: 'json' };

const FRAME = 1000 / T.budget.framesPerSecond, WINDOW = 120; // the time a frame may take, and how many frames are judged together

export class Pace {
  constructor() { this.ms = 16; this.slow = 0; this.last = 0; this.fence = null; this.gaps = []; this.period = FRAME; this.uneven = 0; this.reset(); }
  reset() { this.res = 1; this.late = 0; this.frames = 0; this.calm = 0; this.wait = 1800; this.before = 0; this.fixed = false; }
  /** Refreshes of the display that each frame stays on. 2 at 120 Hz: a card that needs 12 ms would otherwise change between 1 and 2, which is seen as stutter. */
  get beat() { return Math.max(1, Math.round(FRAME / this.period)); }
  /** Call at every refresh. Answers whether it is time for a frame. */
  due(now) {
    if (this.seen) { this.gaps.push(now - this.seen); if (this.gaps.length === 40) { this.period = Math.max(4, this.gaps.sort((a, b) => a - b)[10]); this.gaps = []; } }
    this.seen = now; return now - this.last > (this.beat - 0.5) * this.period;
  }
  /** Take the time since the frame before. Answers 'simpler' or 'stop' when `res`, the share of full resolution, cannot help. */
  push(ms) {
    this.ms = lerp(this.ms, Math.min(ms, 60), 0.03); this.late += ms > Math.max(FRAME, this.beat * this.period) * 1.25 ? 1 : 0; this.slow = ms > 700 ? this.slow + 1 : 0; this.frames++;
    if (this.slow > 2) return this.slow > 4 ? 'stop' : 'simpler';
    if (this.frames < WINDOW) return null;
    const share = this.late / this.frames; this.uneven = Math.round(share * 100); this.frames = this.late = 0; // building the next few blocks holds up a handful of frames, which is not enough to count
    if (this.before) { // a display that only runs at 30 is slow at any size, so give the pixels back
      if (this.ms > this.before * 0.93 && share > 0.9) { this.fixed = true; this.res = 1; }
      this.before = 0;
    }
    this.calm = share < 0.03 ? this.calm + WINDOW : 0;
    if (share > 0.1 && !this.fixed && this.res > 0.62) { this.before = this.ms; this.res *= 0.88; }
    else if (this.ms > 38) return 'simpler';
    else if (this.res < 1 && this.calm > this.wait) { this.res = Math.min(1, this.res / 0.88); this.wait *= 2; this.calm = 0; }
    return null;
  }
}
