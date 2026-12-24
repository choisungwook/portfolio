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
  { name: 'start', secs: 4.2, when: (j) => riding(j) && j.s > 6 && j.s < 110, text: 'Once, on a mountain, a whale went looking for the sea.', ko: '어느 날 산 위에서, 고래 한 마리가 바다를 찾아 나섰다.' },
  { name: 'tree', joke: true, secs: 1.8, when: (j) => riding(j) && soon(j.ago.bump), text: 'The tree was there first.', ko: '나무가 먼저 거기 있었다.' },
  { name: 'trick', joke: true, secs: 1.4, when: (j) => riding(j) && j.s > begun && soon(j.ago.trick), text: 'Nobody taught it that.', ko: '아무도 가르쳐 주지 않았다.' },
  { name: 'breach', joke: true, secs: 3.4, when: (j) => riding(j) && j.s > begun && soon(j.ago.jump), text: "Whales do jump, you know. It's called breaching.", ko: '고래도 뛰어오른다. 브리칭이라고 한다.' },
  { name: 'narrows', secs: 3.4, when: (j) => riding(j) && j.s > 405 && j.s < 470, text: 'Here, even the mountain breathes in.', ko: '여기서는 산마저 숨을 들이쉰다.' },
  { name: 'slow', secs: 3.1, when: (j) => riding(j) && j.still > 0.4 && j.s < 575, text: "No hurry. The sea isn't going anywhere.", ko: '서두를 것 없다. 바다는 어디 가지 않는다.' },
  { name: 'penguin', joke: true, secs: 2.6, when: (j) => riding(j) && j.penguin, text: 'A penguin. It has questions.', ko: '펭귄이다. 궁금한 게 많은 모양이다.' },
  { name: 'halfway', secs: 3.1, when: (j) => riding(j) && j.still > 0.4 && j.s > 800, text: 'Halfway down. Or halfway home.', ko: '반쯤 내려왔다. 아니면 집까지 반쯤 왔다.' },
  { name: 'wood', secs: 3.3, when: (j) => riding(j) && j.s > 985 && j.s < 1090, text: 'The trees sway together, the way seaweed does.', ko: '나무들이 해초처럼 함께 흔들린다.' },
  { name: 'lights', secs: 3.6, when: (j) => riding(j) && j.s > 1205 && j.s < 1330, text: 'And there they are. The lights of the harbour.', ko: '저기 보인다. 항구의 불빛이다.' },
  { name: 'home', secs: 2.9, when: (j) => j.state === 'arrived' && j.since > 0.8 && j.since < 12, text: 'The sea had been waiting all along.', ko: '바다는 줄곧 기다리고 있었다.' },
  { name: 'again', secs: 3.1, when: (j) => j.state === 'lift' && j.since > 1.2 && j.since < 9, text: 'Again? Of course, again.', ko: '다시? 물론, 다시다.' },
];
/** Seconds of silence after each line, at the least. */
export const SILENCE = 3;

export class Narrator {
  /** speak(name) starts the recording, show(text) puts the words on the page; '' takes them away. */
  constructor(speak = () => {}, show = () => {}, korean = false) {
    Object.assign(this, { speak, show, korean });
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

  update(j, dt) {
    if (this.line) {
      this.left -= dt;
      if (this.left > 0) return;
      this.line = null;
      this.quiet = SILENCE;
      this.show('');
    }
    this.quiet -= dt;
    if (this.quiet > 0) return;
    const line = LINES.find((l) => !this.said.has(l.name) && l.when(j));
    if (!line) return;
    this.said.add(line.name);
    this.line = line.name;
    this.left = line.secs + 0.4; // the words stay a moment longer than the voice
    this.speak(line.name);
    this.show(this.korean ? line.ko : line.text);
  }
}
