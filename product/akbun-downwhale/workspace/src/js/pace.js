// Fewer dots when the frames come too slowly, more when there is time to spare.

export class Pace {
  constructor() {
    this.scale = 1;
    this.slow = 0;
    this.quick = 0;
    this.patience = 600; // quick frames in a row before more dots are tried
    this.mean = 1 / 60;
    this.tried = null; // since frames began to come at a steady thirty: the scale before, and how many cuts did not help
    this.held = false; // the screen itself is slow: a phone that saves power shows 30 pictures a second
  }

  /** One frame that took `raw` seconds; returns the scale of the picture. */
  frame(raw) {
    this.mean += (raw - this.mean) * 0.1;
    this.slow = raw > (this.held ? 1 / 24 : 0.0215) ? this.slow + 1 : Math.max(0, this.slow - 0.6);
    this.quick = raw < 0.0175 ? this.quick + 1 : 0;
    if (this.quick > 120) {
      this.held = false; // the power saving is over
      this.tried = null;
    }
    if (this.slow > 30) this.cut();
    else if (this.quick > this.patience && this.scale < 1) {
      this.scale = Math.min(1, this.scale * 1.08);
      this.quick = 0;
    }
    return this.scale;
  }

  cut() {
    this.slow = this.quick = 0;
    // Three cuts leave four dots in ten. If the frames still come at exactly thirty, the dots were not the reason.
    if (Math.abs(this.mean - 1 / 30) < 0.0022) {
      this.tried ??= { scale: this.scale, cuts: 0 };
      if (this.tried.cuts++ >= 3) {
        this.scale = this.tried.scale;
        this.held = true;
        this.tried = null;
        return;
      }
    } else this.tried = null;
    if (this.scale <= 0.45) return;
    this.scale *= 0.86;
    this.patience *= 2; // so a slow computer does not go up and down for ever
  }
}
