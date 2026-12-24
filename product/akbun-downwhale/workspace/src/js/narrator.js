// The storyteller: twelve lines about a whale that looks for the sea, each at most once in a ride, the
// jokes at most once in a visit, and silence between them. No sound here: it only says when, so that it runs in a test.

/**
 * secs: how long the recording in voice/ is. when: the moment the line belongs to. A moment that has passed while
 * another line was said is let go, so she never talks about what is behind the rider.
 * j: { state, since, s, still, penguin, ago }. ago[what]: seconds since the last jump landed ('jump'), a trick was
 * landed ('trick') or a tree was hit ('bump').
 */
const riding = (j) => j.state === 'ride';
const soon = (seconds) => seconds > 0.3 && seconds < 2.5;
const begun = 60; // metres: a jump right at the start does not come before the first sentence of the story
export const LINES = [
  { name: 'start', secs: 4.2, when: (j) => riding(j) && j.s > 6 && j.s < 110 },
  { name: 'tree', joke: true, secs: 1.8, when: (j) => riding(j) && soon(j.ago.bump) },
  { name: 'trick', joke: true, secs: 1.4, when: (j) => riding(j) && j.s > begun && soon(j.ago.trick) },
  { name: 'breach', joke: true, secs: 3.4, when: (j) => riding(j) && j.s > begun && soon(j.ago.jump) },
  { name: 'narrows', secs: 3.4, when: (j) => riding(j) && j.s > 405 && j.s < 470 },
  { name: 'slow', secs: 3.1, when: (j) => riding(j) && j.still > 0.4 && j.s < 575 },
  { name: 'penguin', joke: true, secs: 2.6, when: (j) => riding(j) && j.penguin },
  { name: 'halfway', secs: 3.1, when: (j) => riding(j) && j.still > 0.4 && j.s > 800 },
  { name: 'wood', secs: 3.3, when: (j) => riding(j) && j.s > 985 && j.s < 1090 },
  { name: 'lights', secs: 3.6, when: (j) => riding(j) && j.s > 1205 && j.s < 1330 },
  { name: 'home', secs: 2.9, when: (j) => j.state === 'arrived' && j.since > 0.8 && j.since < 12 },
  { name: 'again', secs: 3.1, when: (j) => j.state === 'lift' && j.since > 1.2 && j.since < 9 },
];
/** Seconds of silence after each line, at the least. */
export const SILENCE = 3;

export class Narrator {
  /** speak(name) starts the recording, show(name) puts its words on the page; '' takes them away. */
  constructor(speak = () => {}, show = () => {}) {
    Object.assign(this, { speak, show });
    this.begin();
  }

  /** A new ride: the story may be told again, the jokes not. */
  begin() {
    if (this.line) this.show('');
    this.said = new Set(LINES.filter((l) => l.joke && this.said?.has(l.name)).map((l) => l.name));
    this.line = null;
    this.left = 0;
    this.quiet = 0;
  }

  /** busy: something else is on the screen that was just caused by the rider. She waits, or lets her moment go. */
  update(j, dt, busy = false) {
    if (this.line) {
      this.left -= dt;
      if (this.left > 0) return;
      this.line = null;
      this.quiet = SILENCE;
      this.show('');
    }
    this.quiet -= dt;
    if (this.quiet > 0 || busy) return;
    const line = LINES.find((l) => !this.said.has(l.name) && l.when(j));
    if (!line) return;
    this.said.add(line.name);
    this.line = line.name;
    this.left = line.secs + 0.4; // the words stay a moment longer than the voice
    this.speak(line.name);
    this.show(line.name);
  }
}
