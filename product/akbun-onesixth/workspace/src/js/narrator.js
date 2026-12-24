// The voice: eleven lines for the whole way, each once, and silence between them.

import { RING } from './ground.js';

const first = (j) => j.mode === 'drift' && !j.launches;

/** secs: how long the recording in voice/ is. when: the moment it belongs to. A moment that has passed is let go. */
export const LINES = [
  { name: 'open', secs: 3.7, when: (j) => first(j) && j.since > 2.2 && j.since < 15 },
  { name: 'law', secs: 6.6, when: (j) => first(j) && j.since > 9.5 && j.since < 40 },
  { name: 'worlds', secs: 3.2, when: (j) => first(j) && j.since > 24 },
  { name: 'caught', secs: 3.6, when: (j) => j.mode === 'fall' && j.since > 0.8 && j.since < 8 },
  { name: 'closer', secs: 2.7, when: (j) => j.mode === 'fall' && j.since > 12 },
  { name: 'landed', secs: 6, when: (j) => j.mode === 'moon' && j.landings === 1 && j.since > 1.4 && j.since < 8 },
  { name: 'flag', secs: 5.7, when: (j) => j.mode === 'moon' && j.flag.planted && j.ring > RING.r + 60 },
  { name: 'run', secs: 2.6, when: (j) => j.mode === 'moon' && j.strides > 6 && j.ring > RING.r + 60 },
  { name: 'ring', secs: 4.7, when: (j) => j.mode === 'moon' && j.ring < RING.r + 45 },
  { name: 'leave', secs: 2.7, when: (j) => j.mode === 'launch' && j.since > 2.4 && j.since < 9 },
  { name: 'after', secs: 3.9, when: (j) => j.mode === 'drift' && j.launches > 0 && j.since > 3 && j.since < 20 },
];
/** Seconds of silence after each line, at the least. */
export const SILENCE = 4;
/** Hints that cannot wait until a line is over. */
const URGENT = new Set(['let', 'hold', 'edge']);

export class Narrator {
  constructor(speak = () => {}) {
    this.speak = speak;
    this.said = new Set();
    this.line = ''; // what is being said
    this.left = 0;
    this.quiet = 0;
  }

  update(j, dt) {
    if (this.line) {
      this.left -= dt;
      if (this.left > 0) return;
      this.line = '';
      this.quiet = SILENCE;
    }
    this.quiet -= dt;
    if (this.quiet > 0) return;
    const l = LINES.find(({ name, when }) => !this.said.has(name) && when(j));
    if (!l) return;
    this.said.add(l.name);
    this.line = l.name;
    this.left = l.secs;
    this.speak(l.name);
  }

  /** One sentence on the screen at a time: the line being said, or else the hint. */
  over(hint) {
    return this.line && !URGENT.has(hint) ? `voice.${this.line}` : hint;
  }
}
