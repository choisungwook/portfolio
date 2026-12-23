// Fewer dots when frames come too slowly, more when there is time to spare.

/** Dots a picture may have. A phone closes a page that asks for too much. */
export const MOST_DOTS = { phone: 1.5e6, desk: 3.4e6 };

export function size(width, height, ratio, phone, scale = 1) {
  const k = Math.min(ratio, 2) * scale, most = phone ? MOST_DOTS.phone : MOST_DOTS.desk;
  const fit = Math.min(k, Math.sqrt(most / (width * height)));
  return [Math.max(1, Math.round(width * fit)), Math.max(1, Math.round(height * fit))];
}

export class Pace {
  constructor() {
    this.scale = 1;
    this.slow = 0;
    this.quick = 0;
    this.patience = 600; // quick frames in a row before more dots are tried
  }
  /** One frame that took `raw` seconds. */
  frame(raw) {
    this.slow = raw > 0.0215 ? this.slow + 1 : Math.max(0, this.slow - 0.6);
    this.quick = raw < 0.0175 ? this.quick + 1 : 0;
    if (this.slow > 30 && this.scale > 0.5) {
      this.scale *= 0.86;
      this.slow = this.quick = 0;
      this.patience *= 2; // so a slow device does not go up and down for ever
    } else if (this.quick > this.patience && this.scale < 1) {
      this.scale = Math.min(1, this.scale * 1.08);
      this.quick = 0;
    }
    return this.scale;
  }
}
