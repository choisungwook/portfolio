// The ride itself: a board on the mountain. No picture and no sound, so that it runs in a test.

import { FINISH, centre, courseYaw, drift, halfWidth } from './mountain.js';
import { trickWorth } from './tricks.js';
import { add, clamp, cross, dot, ease, len, mad, mul, norm, reject, smooth, wrapAngle } from './math.js';

const G = 9.81;
const EASY = 9; // the speed that deep snow leaves
export const STEP = 1 / 120;

export class Ride {
  constructor(mountain, on = () => {}) {
    this.mountain = mountain;
    this.on = on;
    this.reset();
  }

  reset(s = 0) {
    const x = centre(s);
    this.pos = [x, this.mountain.height(x, -s), -s];
    this.vel = [0, 0, 0];
    this.yaw = courseYaw(s);
    this.lean = 0;
    this.crouch = 0;
    this.spin = 0; // turned in the air, on top of the way travelled
    this.spinRate = 0;
    this.grounded = true;
    this.airTime = 0;
    this.normal = this.mountain.normal(x, -s);
    this.wobble = 0;
    this.spray = 0;
    this.arrived = false;
    this.wantJump = 0;
    this.bumpWait = 0;
    this.time = 0;
    this.mark = { s, t: 0 };
    this.help = 0;
    this.load = 1; // how heavy the rider feels: 1 at rest, 0 in the air
    this.grab = null; // the hold on the board, while it lasts
    this.held = {}; // seconds of each hold in this jump
    this.still = 0; // how deep the snow is here, 0..1
    this.rise = 0; // in the air: how quickly it leaves the snow, m/s
    this.landIn = Infinity; // and in how many seconds it is back
    this.best = null; // the best trick of the ride: { halfTurns, grab, worth }
  }

  get s() {
    return -this.pos[2];
  }
  get speed() {
    return len(this.vel);
  }

  /** input: steer -1..1, tuck 0..1, brake 0..1, jump (true once, when it is asked for), grab (a name from tricks.js) */
  step(input, dt = STEP) {
    this.time += dt;
    if (this.arrived) return;
    this.wantJump = input.jump ? 0.14 : Math.max(0, this.wantJump - dt);
    this.bumpWait = Math.max(0, this.bumpWait - dt);
    this.wobble *= Math.exp(-2.6 * dt);
    this.lean += (input.steer - this.lean) * ease(this.grounded ? 6.5 : 4, dt);
    const crouch = Math.max(input.tuck, input.brake * 0.45, this.wantJump > 0 ? 0.8 : 0);
    this.crouch += (crouch - this.crouch) * ease(9, dt);
    if (this.grounded) this.ride(input, dt);
    else this.fly(input, dt);
    // Wedged between trees: for a moment nothing is in the way, and the board looks for the run.
    this.help = Math.max(0, this.help - dt);
    if (input.brake > 0.1 || Math.abs(this.s - this.mark.s) > 3) this.mark = { s: this.s, t: 0 };
    else this.mark.t += dt;
    if (this.mark.t > 2.2) {
      this.mark.t = 0;
      this.help = 2.2;
    }
    if (this.help === 0) this.avoid();
    this.hold(dt);
  }

  ride(input, dt) {
    const s = this.s;
    const w = halfWidth(s);
    const d = this.pos[0] - centre(s);
    let v = this.speed;

    // Turning: your lean, and with no lean at all the board finds its own way down.
    const course = courseYaw(s + 6 + v * 0.35);
    const off = wrapAngle(this.yaw - course);
    // In the square the ride is over, and the board comes to rest by itself.
    const over = this.help > 0 ? 1 : smooth(FINISH - 270, FINISH - 170, s);
    let rate = this.lean * (2.05 - Math.min(v, 32) * 0.03) * (1 - over);
    if (Math.abs(off) > 0.85 && Math.sign(off) === Math.sign(rate)) rate *= clamp(1 - (Math.abs(off) - 0.85) * 3);
    const free = Math.max(over, 1 - Math.min(1, Math.abs(input.steer) * 1.6));
    const home = clamp(-d / w, -1.2, 1.2) * 0.42;
    rate += free * clamp(wrapAngle(course + home - this.yaw) * 1.5, -0.9, 0.9);
    const edge = Math.abs(d) - w;
    if (edge > -3) rate += clamp(edge + 3, 0, 10) * 0.2 * wrapAngle(course - Math.sign(d) * 0.55 - this.yaw);
    this.yaw = wrapAngle(this.yaw + rate * dt);
    // A turn at speed presses the rider down.
    this.load += (Math.min(3, Math.hypot(1, (rate * v) / G)) - this.load) * ease(9, dt);

    const n = this.normal;
    const f = norm(reject([Math.sin(this.yaw), 0, -Math.cos(this.yaw)], n));
    const side = cross(f, n);
    let vf = dot(this.vel, f);
    let vs = dot(this.vel, side);
    const slip = vs * (1 - Math.exp(-(4.6 - input.brake * 2.6) * dt));
    vs -= slip;
    vf += Math.abs(slip) * 0.65; // an edge that holds keeps most of the speed
    vf -= G * f[1] * dt;
    vs -= G * side[1] * dt * 0.35;
    const drag = 0.0052 - 0.002 * this.crouch * (input.tuck > 0 ? 1 : 0) + 0.0022 * Math.abs(this.lean);
    vf -= (0.22 + drag * vf * Math.abs(vf)) * dt;
    this.still = drift(s);
    if (vf > 33) vf -= (vf - 33) * 0.7 * dt; // past this it is only a blur
    if (vf > EASY) vf -= (vf - EASY) * 2.4 * this.still * dt;
    if (input.brake < 0.1 && s < FINISH - 30) {
      if (vf < 4) vf += 2.4 * dt; // a push with the foot
      else if (s < FINISH - 150) vf += 6 * clamp(1 - vf / 25) * dt; // turning a lot must not make it a long way
    }
    if (input.brake > 0) vf -= Math.min(Math.max(vf, 0), input.brake * 9 * dt);
    if (s > FINISH - 125) {
      const left = Math.max(FINISH - s, 0.6);
      const need = (vf * vf) / (2 * left);
      if (need > 2.4) vf -= Math.min(Math.max(vf, 0), need * dt);
    }
    if (edge > 2) vs -= Math.sign(d) * dot(side, [1, 0, 0]) * Math.min(edge - 2, 14) * 3.2 * dt;
    this.vel = add(mul(f, vf), mul(side, vs));
    v = this.speed;
    this.spray = clamp((Math.abs(this.lean) * v) / 24 + Math.abs(vs) / 9 + (input.brake * v) / 14);

    if (s > FINISH - 34 && v < 0.55) {
      this.arrived = true;
      this.vel = [0, 0, 0];
      this.spray = 0;
      this.on('arrive', 0);
      return;
    }

    if (this.wantJump > 0) {
      this.wantJump = 0;
      // Where the snow falls away by itself, at the lip of a ramp, less is needed to fly far.
      const ahead = mad(this.pos, this.vel, 0.6);
      const push = 4.6 + Math.min(v, 20) * 0.045 - clamp((ahead[1] - this.mountain.height(ahead[0], ahead[2])) * 0.7, 0, 2.8);
      this.vel = mad(this.vel, norm(add(n, [0, 1.2, 0])), push);
      this.leave();
      this.on('jump', 1);
    }
    this.move(dt);
  }

  leave() {
    this.grounded = false;
    this.airTime = 0;
    this.spinRate = this.lean * 2.2;
    this.spray = 0;
    this.held = {};
  }

  fly(input, dt) {
    this.airTime += dt;
    this.vel[1] -= G * dt;
    this.load += -this.load * ease(7, dt);
    this.still = drift(this.s);
    const [x, y, z] = this.pos;
    const n = this.mountain.normal(x, z);
    this.rise = dot(this.vel, n);
    const gap = Math.max(0, y - this.mountain.height(x, z)) * n[1];
    const g = G * n[1];
    this.landIn = (this.rise + Math.sqrt(this.rise * this.rise + 2 * g * gap)) / g;
    this.grab = (this.airTime > 0.12 && input.grab) || null;
    if (this.grab) this.held[this.grab] = (this.held[this.grab] ?? 0) + dt;
    this.spinRate += (input.steer * (this.grab ? 7.4 : 6.4) - this.spinRate) * ease(3.2, dt);
    this.spin += this.spinRate * dt;
    // A hand of wind that keeps a jump over the run.
    const d = this.pos[0] + this.vel[0] * 0.6 - centre(this.s + 10);
    const over = Math.abs(d) - halfWidth(this.s) * 0.8;
    if (over > 0) this.vel[0] -= Math.sign(d) * Math.min(over, 9) * 3 * dt;
    this.move(dt);
  }

  move(dt) {
    const was = this.grounded;
    this.pos = mad(this.pos, this.vel, dt);
    const y = this.mountain.height(this.pos[0], this.pos[2]);
    const n = this.mountain.normal(this.pos[0], this.pos[2]);
    const gap = this.pos[1] - y;
    const into = dot(this.vel, n);
    if (was) {
      // Snow holds the board until the ground falls away faster than gravity can follow.
      if (gap > 0.02 && into > 1.5) {
        this.leave();
        this.on('air', this.speed);
      } else {
        this.pos[1] = y;
        this.vel = reject(this.vel, n);
      }
    } else if (gap <= 0) {
      this.pos[1] = y;
      this.land(n, into);
    }
    this.normal = this.grounded ? norm(add(mul(this.normal, 1 - ease(16, dt)), mul(n, ease(16, dt)))) : this.normal;
  }

  land(n, into) {
    const hit = Math.max(0, -into);
    this.vel = reject(this.vel, n);
    this.grounded = true;
    const turns = Math.round(this.spin / Math.PI);
    const rest = this.spin - turns * Math.PI;
    const [grab = null, held = 0] = Object.entries(this.held).sort((a, b) => b[1] - a[1]).find(([, t]) => t > 0.18) ?? [];
    const late = this.grab && hit > 2.5; // both hands were still at the board
    const clean = Math.abs(rest) <= 0.95 && hit <= 13;
    this.grab = null;
    this.load = 1 + clamp(hit / 5, 0, 2);
    if (!clean) {
      this.vel = mul(this.vel, 0.72);
      this.wobble = 1;
    }
    if (late) this.wobble = Math.max(this.wobble, 0.6);
    if (this.speed > 1) {
      // The way travelled is the new way at once; the board gets there with a skid, by what `hold` lets go.
      const was = this.yaw;
      this.yaw = Math.atan2(this.vel[0], -this.vel[2]);
      this.spin += wrapAngle(was - this.yaw);
    }
    this.crouch = Math.max(this.crouch, clamp(hit / 7));
    const trick = { halfTurns: Math.abs(turns), grab, worth: trickWorth(Math.abs(turns), grab, held) };
    if (clean && trick.worth > (this.best?.worth ?? 0)) this.best = trick;
    this.on('land', hit, { ...trick, held, clean, air: this.airTime });
  }

  /** Trees, rocks and houses are gone around, not crashed into: a knock, a puff of snow, and on. */
  avoid() {
    for (const o of this.mountain.near(this.pos[0], this.pos[2])) {
      const dx = this.pos[0] - o.x;
      const dz = this.pos[2] - o.z;
      const reach = o.r + 0.35;
      const q = dx * dx + dz * dz;
      if (q > reach * reach || this.pos[1] > o.y + o.h * 0.8) continue;
      const l = Math.sqrt(q) || 1;
      const n = [dx / l, 0, dz / l];
      this.pos[0] = o.x + n[0] * reach;
      this.pos[2] = o.z + n[2] * reach;
      const floor = this.mountain.height(this.pos[0], this.pos[2]);
      if (this.grounded || this.pos[1] < floor) this.pos[1] = floor;
      const into = dot(this.vel, n);
      if (into < 0) this.vel = mad(this.vel, n, -into * 1.25);
      if (this.bumpWait > 0) continue;
      this.bumpWait = 0.7;
      const hard = -into;
      this.vel = mul(this.vel, clamp(1 - hard / 45, 0.55, 1));
      const turn = clamp(wrapAngle(Math.atan2(n[0], -n[2]) - this.yaw), -0.5, 0.5);
      this.yaw += turn;
      this.spin -= turn; // as at a landing, the board comes round after
      if (hard > 2) {
        this.wobble = 1;
        this.on('bump', hard, { tree: o.tree });
      }
    }
  }

  /** On snow, whatever was left of a spin settles to the nearer end of the board. */
  hold(dt) {
    if (!this.grounded) return;
    const to = Math.round(this.spin / Math.PI) * Math.PI;
    this.spin += (to - this.spin) * ease(6.5, dt);
    if (Math.abs(to - this.spin) < 0.002) this.spin = wrapAngle(to);
  }
}
