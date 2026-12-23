// The picture on the graphics card: made once, taken away by the browser at any moment, and made again.
// Nothing here knows WebGL or the page, so it runs in a test.

const SPELL = 120; // seconds in which losses count together

export class Picture {
  /**
   * make(alive): builds a renderer, step by step, and stops when alive() says no.
   * guard: see quality.js. hidden(): whether the page is out of sight. now(): seconds.
   */
  constructor({ make, guard, hidden, now }) {
    Object.assign(this, { make, guard, hidden, now });
    this.renderer = null;
    this.ready = false; // there is something to draw into
    this.gone = false; // taken away, and not yet given back
    this.losses = [];
    this.turn = 0; // which building counts: an older one must not go on beside it
  }

  /** The browser keeps taking it away from a page in front, however little it holds. */
  get hopeless() {
    return this.losses.length > 3;
  }

  /** Says whether there is a picture now. If it is lost on the way, whoever gives it back asks again. */
  async raise() {
    const turn = ++this.turn;
    this.ready = false;
    if (this.gone || this.hopeless) return false;
    const alive = () => turn === this.turn && !this.gone;
    let renderer;
    try {
      renderer = await this.make(alive);
    } catch (e) {
      if (!alive()) return false; // it failed because the card was taken away under it
      throw e;
    }
    if (!alive()) return false;
    this.renderer = renderer;
    this.ready = true;
    return true;
  }

  lose() {
    this.turn++;
    this.ready = false;
    this.gone = true;
    // A phone takes the card from pages out of sight. That says nothing against this page.
    if (this.hidden()) return;
    this.losses = [...this.losses.filter((t) => this.now() - t < SPELL), this.now()];
    this.guard.lower(true);
  }

  back() {
    this.gone = false;
  }
}
