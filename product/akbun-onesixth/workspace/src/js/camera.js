// The camera is never put anywhere. Every wish passes through easings, one after the other, so the
// picture has no jump and no corner in it, whatever happens to the traveller.

import { R, toPlane } from './ground.js';
import { HOLD } from './journey.js';
import { back, clamp, copy, ease, facing, len, lerp, mad, norm, scale, set, smooth, square, toward, up, vec } from './math.js';

const L = vec(), U = vec(), A = vec(), Q = [0, 0, 0, 1], uv = [0, 0];

/** A number that follows another, twice eased. */
class Soft {
  constructor(x) {
    this.a = this.b = x;
  }
  to(x, k) {
    this.a += (x - this.a) * k;
    this.b += (this.a - this.b) * k;
    return this.b;
  }
}

export class Camera {
  constructor(journey) {
    this.j = journey;
    this.eye = vec();
    this.q = [0, 0, 0, 1];
    this.first = [0, 0, 0, 1];
    this.second = [0, 0, 0, 1];
    this.far = new Soft(30);
    this.high = new Soft(0);
    this.side = new Soft(0);
    this.fov = new Soft(0.8);
    this.rate = new Soft(1);
    this.bob = new Soft(0);
    this.lift = 0;
    this.shake = [0, 0]; // a blow in the ground: how far, how fast
    this.idle = 0;
    this.title = true;
    this.x = vec();
    this.y = vec();
    this.z = vec();
    facing(this.first, journey.fwd, journey.up);
    this.q.splice(0, 4, ...this.first);
    this.second.splice(0, 4, ...this.first);
    this.update(0, false);
  }

  /** touched: whether any hand did something. Left alone in space, the camera drifts off. */
  update(dt, touched) {
    const j = this.j;
    this.idle = touched || j.mode !== 'drift' ? 0 : this.idle + dt;
    let far = 8, high = 0.9, side = 0, fov = 0.86, rate = 2.4, tip = 0.05;
    let bob = 0;
    copy(L, j.fwd);
    copy(U, j.up);
    norm(A, j.pos);
    if (j.mode === 'drift') {
      const alone = smooth(6, 40, this.idle);
      far = this.title ? 22 : lerp(8, 90, alone) + 4.5 * j.thrust; // the push carries the traveller off, ahead of the eye
      high = this.title ? 1 : 0.9;
      side = this.title ? 5 : 0;
      rate = this.title ? 1.2 : lerp(2.4, 0.7, smooth(4, 8, this.idle));
      fov = 0.86 + 0.18 * j.thrust;
    } else {
      // Below the way ahead by `down` radians.
      let down;
      if (j.mode === 'fall') {
        const alt = Math.max(0, j.alt);
        down = lerp(0.32, 1.32, smooth(0, 1900, alt));
        far = lerp(9, 17, smooth(20, 500, alt));
        rate = lerp(0.75, 1.6, smooth(400, 40, alt)) * smooth(-1, 4, j.since);
        high = 1.2;
        fov = 0.92;
      } else if (j.mode === 'moon') {
        const speed = len(j.vel);
        far = lerp(6.4, 9.5, clamp(speed / 9)) - j.charge * 1.4;
        high = 0.55;
        down = 0.17 - j.charge * 0.3;
        if (j.work) {
          // Beside the shoulder, so that the back does not hide what the hands do.
          side = 1.45;
          far = 6.4;
          high = 0.8;
        }
        rate = 2.6;
        bob = clamp(j.alt, 0, 6);
        fov = 0.88 + 0.1 * clamp(speed / 9);
      } else {
        const t = j.since;
        down = lerp(-0.62, 1.38, smooth(3, 12.5, t));
        far = lerp(9, 20, smooth(0, 4, t));
        rate = lerp(1.9, 1.1, smooth(1, 4, t));
        high = 0.4;
        fov = 0.98;
      }
      mad(L, scale(L, j.head, Math.cos(down)), A, -Math.sin(down));
      mad(U, scale(U, A, Math.cos(down)), j.head, Math.sin(down));
      tip = 0;
    }
    if (tip) {
      mad(L, L, U, -tip);
      square(U, U, norm(L, L));
    }
    this.rate.to(rate, ease(3, dt));
    const s = ease(this.rate.b * 0.8, dt);
    const turn = ease(this.rate.b * 1.4, dt);
    toward(this.first, facing(Q, L, U), turn);
    toward(this.second, this.first, turn);
    toward(this.q, this.second, turn);
    this.far.to(far, s);
    this.high.to(high, s);
    this.side.to(side, s);
    this.fov.to(fov, s);
    // On the ground the camera follows only part of every bound, so that the traveller is seen to rise.
    this.bob.to(j.mode === 'moon' ? bob : 0, ease(5, dt));

    up(this.y, this.q);
    back(this.z, this.q);
    const { x, y, z } = this;
    set(x, y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]);
    mad(this.eye, j.pos, z, this.far.b);
    mad(this.eye, this.eye, y, this.high.b);
    mad(this.eye, this.eye, x, this.side.b);
    mad(this.eye, this.eye, A, 1 - this.bob.b * 0.5);
    this.shake[1] += (-this.shake[0] * 900 - this.shake[1] * 11) * Math.min(dt, 0.02);
    this.shake[0] += this.shake[1] * Math.min(dt, 0.02);
    mad(this.eye, this.eye, y, this.shake[0]);
    this.clear(dt);
  }
  blow(k) {
    this.shake[1] -= k;
  }

  /** Stays off the ground. The lift rises and sinks softly too, with a hard floor under it. */
  clear(dt) {
    if (len(this.eye) > R + 400) {
      this.lift += (0 - this.lift) * ease(1.5, dt);
      this.over = 1e4;
    } else {
      norm(A, this.eye);
      toPlane(uv, this.eye);
      const alt = len(this.eye) - R - this.j.ground.height(uv[0], uv[1]);
      const want = Math.max(0, 1.5 - alt);
      this.lift += (want - this.lift) * ease(want > this.lift ? 7 : 2, dt);
      if (alt + this.lift < 0.35) this.lift = 0.35 - alt;
      this.over = alt + this.lift;
    }
    if (this.lift > 1e-4) mad(this.eye, this.eye, norm(A, this.eye), this.lift);
  }

  /** Upright pictures would cut the traveller off at the sides, so they open the angle. */
  angle(aspect) {
    const h = Math.tan(this.fov.b / 2);
    return 2 * Math.atan(Math.min(1.05, Math.max(h, (h * 0.82) / aspect)));
  }
}

/** 0 far out, 1 where the Moon takes hold: how much of the lesson about gravity is on the screen. */
export const nearness = (r) => smooth(3.6 * R, HOLD, r);
