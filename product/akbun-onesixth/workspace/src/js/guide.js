// Which one sentence helps now, if any. Most of the time none does, and the dark stays empty.

import { RING } from './ground.js';
import { EDGE, HOLD } from './journey.js';
import { clamp, dot, ease, len, smooth } from './math.js';
import { nearness } from './camera.js';

/** Seconds after which a hint has been read, or is not wanted. The pointer goes on showing the way. */
const LONG = { push: 25, turn: 10, run: 25, beat: 25, light: 14 };

export class Guide {
  constructor() {
    this.spent = { push: 0, turn: 0, run: 0, beat: 0, light: 0 };
    this.pushed = 0; // seconds of thrust so far
    this.turned = 0;
    this.on = 0; // seconds since the flag or the landing
    this.praised = 0;
    this.lesson = { rings: 0, draw: 0, mark: 0, law: 0 };
  }

  /** Returns the name of the sentence, or ''. */
  say(j, hand, dt) {
    const key = this.choose(j, hand, dt);
    if (!(key in LONG)) return key;
    this.spent[key] += dt;
    return this.spent[key] > LONG[key] ? '' : key;
  }

  choose(j, hand, dt) {
    if (j.mode === 'drift') {
      this.on = 0;
      if (hand.push) this.pushed += dt;
      if (hand.turn || hand.tip || hand.turned || hand.tipped) this.turned += dt;
      if (len(j.pos) > EDGE * 0.97) return 'edge';
      if (j.launches && j.since < 9) return j.since > 2 ? 'after' : '';
      if (j.launches) return '';
      if (this.pushed < 1.4) return j.since > 1.5 ? 'push' : '';
      const ahead = -dot(j.fwd, j.pos) / len(j.pos);
      if (ahead < 0.8 || (this.turned < 0.6 && this.spent.turn < 5)) return 'turn';
      return '';
    }
    if (j.mode === 'fall') return j.r > HOLD * 0.8 ? 'fall' : '';
    if (j.mode === 'launch') return j.since > 5 && j.since < 11 ? 'back' : '';
    this.on += dt;
    if (j.charge >= 1) return 'let';
    if (j.ring < RING.r - 1.5) return 'hold';
    if (this.on < 2.4) return '';
    if (!j.flag.planted && j.landings === 1 && this.on < 16 && j.strides < 2) return 'flag';
    if (j.strides < 4 && this.spent.run < LONG.run) return 'run';
    if (j.good < 3 && this.praised === 0) {
      if (this.spent.beat < LONG.beat) return 'beat';
      return 'light';
    }
    if (this.praised < 5) {
      this.praised += dt;
      return 'good';
    }
    return j.ring < 260 || this.on > 30 ? 'light' : '';
  }

  /** How much of the drawn lesson shows: everything eased, so it writes itself and fades. */
  teach(j, dt) {
    const l = this.lesson, near = nearness(j.r);
    let show = 0;
    if (j.mode === 'drift') show = near;
    else if (j.mode === 'fall') show = 1;
    else if (j.mode === 'launch') show = 1 - smooth(14, 22, j.since);
    else show = j.since < 9 ? 1 : 0;
    l.law += (show - l.law) * ease(1.1, dt);
    const rings = j.mode === 'moon' ? 0 : show;
    l.rings += (rings - l.rings) * ease(1.1, dt);
    if (l.law < 0.02 && !show) l.draw = 0;
    else if (show > 0.05) l.draw = clamp(l.draw + dt / 5);
    const learning = j.mode === 'moon' && j.strides > 0 ? (j.good < 8 ? 1 : 0.45) : 0;
    l.mark += (learning - l.mark) * ease(2, dt);
    return l;
  }
}
