// How the bike moves: pedals, brakes, leaning, tricks, kerbs, walls and bridge decks.
import { inside, toSegment } from './geo.js';
import { inWater } from './plan.js';
import { SPANS, KERB } from './world.js';
import { clamp, damp, lerp, wrapAngle } from './math.js';

export const MPH = 2.23694;
const BASE = 1.12, RADIUS = 0.42;

export class Ride {
  constructor(city) { this.city = city; this.events = []; this.place(0, 0, 0); }
  place(x, z, yaw) { Object.assign(this, { x, z, yaw, y: 0, v: 0, vy: 0, steer: 0, lean: 0, pitch: 0, skid: 0, crank: 0, roll: 0, bump: 0, air: false, effort: 0, stand: 0, hands: 0, deck: null, odo: this.odo || 0 }); this.y = this.ground(x, z); }

  /** Height of the surface at a point: road, pavement, or the bridge you are on. */
  ground(x, z) {
    if (this.deck) return this.deck.deck(clamp(this.along(this.deck, x, z).t)) + 0.02;
    for (const b of this.city.blockGrid.at(x, z)) if (x > b.box.x0 && x < b.box.x1 && z > b.box.z0 && z < b.box.z1 && inside(b.curb, x, z)) return KERB + (b.park?.big ? 0.075 : 0);
    return 0;
  }
  along(s, x, z) { const dx = x - s.p.x, dz = z - s.p.z; return { t: (dx * s.dx + dz * s.dz) / s.len, o: -dx * s.dz + dz * s.dx }; }

  step(dt, key) {
    const was = this.v, seat = Math.abs(this.v) > 0.4;
    // Legs and brakes.
    this.stand = damp(this.stand, key.stand && key.pedal ? 1 : 0, 7, dt); this.effort = damp(this.effort, key.pedal ? 1 : 0, 5, dt);
    const top = lerp(8.9, 12.6, this.stand);
    let a = -Math.sign(this.v) * (0.1 + 0.006 * this.v * this.v);
    if (key.pedal && !this.air) a += lerp(2.3, 3.4, this.stand) * Math.max(0, 1 - (this.v / top) ** 2);
    if (key.brake && !this.air) { if (this.v > 0.15) a -= 5.6; else a = this.v > -1 ? -1.3 : 0; }
    if (key.skid && this.v > 1.5 && !this.air) a -= 3.4;
    if (this.deck && !this.air) { const q = this.along(this.deck, this.x, this.z), e = 0.004, slope = (this.deck.deck(clamp(q.t + e)) - this.deck.deck(clamp(q.t - e))) / (2 * e * this.deck.len), dir = Math.sin(this.yaw) * this.deck.dx - Math.cos(this.yaw) * this.deck.dz; a -= 9.8 * slope * dir * 0.75; }
    this.v += a * dt; if (!key.pedal && !key.brake && Math.abs(this.v) < 0.06) this.v = 0;

    // Steering eases off with speed, so that the tyres never have to hold more than they can.
    const v = Math.abs(this.v), most = Math.min(0.62, Math.atan(BASE * 4.6 / Math.max(v * v, 0.5)));
    this.steer = damp(this.steer, key.turn * most, key.hands ? 2.4 : 6, dt);
    let rate = this.air ? 0 : this.v * Math.tan(this.steer) / BASE;
    if (v < 1 && key.turn) rate += key.turn * (1 - v) * 1.1; // walk the bike round
    this.yaw = wrapAngle(this.yaw + rate * dt);
    this.lean = damp(this.lean, Math.atan(v * rate / 9.8) * 0.92, 7, dt);
    this.skid = damp(this.skid, key.skid && v > 1.5 ? (key.turn || 0.35) * 0.55 : 0, 5, dt);
    this.hands = damp(this.hands, key.hands ? 1 : 0, 5, dt);

    // Tricks tip the whole bike about one wheel.
    const tip = key.wheelie && key.brake && v > 1.2 ? -0.36 : key.wheelie && (v > 1.2 || key.pedal) ? 0.52 : 0;
    this.pitch = damp(this.pitch, tip, tip ? 4 : 7, dt); this.track = key.wheelie && v < 0.4;
    if (key.hop && !this.air) { this.vy = 2.9; this.air = true; this.events.push(['hop', 1]); }

    const fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw), ox = this.x, oz = this.z;
    this.x += fx * this.v * dt; this.z += fz * this.v * dt; this.collide(dt);
    if (!Number.isFinite(this.x + this.z)) { this.x = ox; this.z = oz; this.v = 0; }
    this.bridge();

    const g = this.ground(this.x, this.z);
    if (this.air) { this.vy -= 9.8 * dt; this.y += this.vy * dt; if (this.y <= g) { this.y = g; this.air = false; this.bump = 0.05; this.events.push(['land', 1]); } }
    else { if (Math.abs(g - this.y) > 0.05 && !this.deck) { this.bump = 0.045; this.events.push(['kerb', Math.min(1, v / 6)]); this.v *= 0.94; } this.y = damp(this.y, g, this.deck ? 60 : 22, dt); }
    this.bump = damp(this.bump, 0, 9, dt);
    this.roll += this.v * dt / 0.345; if (key.pedal) this.crank += Math.max(1.5, this.v * 1.05) * dt; this.odo += Math.abs(this.v) * dt;
    this.stopping = was > this.v + 2.5 * dt && key.brake && seat;
  }

  push(nx, nz, depth) { // out of something solid; only the speed into it is lost
    this.x += nx * depth; this.z += nz * depth;
    const into = -(Math.sin(this.yaw) * nx - Math.cos(this.yaw) * nz) * Math.sign(this.v || 1);
    if (into > 0.05) { if (Math.abs(this.v) * into > 1.6 && !this.hit) { this.events.push(['bump', clamp(Math.abs(this.v) * into / 8)]); this.bump = 0.06; this.hit = 0.4; } this.v *= 1 - into * 0.75; }
  }
  collide(dt) {
    this.hit = Math.max(0, (this.hit || 0) - dt) || 0;
    if (this.deck) return;
    for (const ahead of [0.62, -0.45]) {
      const px = this.x + Math.sin(this.yaw) * ahead, pz = this.z - Math.cos(this.yaw) * ahead;
      for (const b of this.city.solid.at(px, pz)) {
        if (px < b.box.x0 - RADIUS || px > b.box.x1 + RADIUS || pz < b.box.z0 - RADIUS || pz > b.box.z1 + RADIUS) continue;
        let best = -1e9, nx = 0, nz = 0; // lots are convex: the edge we are least inside of is the one to leave by
        b.poly.forEach((p, i) => { const q = b.poly[(i + 1) % b.poly.length], l = Math.hypot(q.x - p.x, q.z - p.z), ax = (q.z - p.z) / l, az = -(q.x - p.x) / l, d = (px - p.x) * ax + (pz - p.z) * az; if (d > best) { best = d; nx = ax; nz = az; } });
        if (best < RADIUS && best > -14) this.push(nx, nz, RADIUS - best);
      }
    }
    for (const o of this.posts || []) { const dx = this.x - o[0], dz = this.z - o[1], d = Math.hypot(dx, dz), r = o[2] + 0.35; if (d < r && d > 1e-4) this.push(dx / d, dz / d, r - d); }
    for (const c of this.cars || []) { // a car is a box
      const s = Math.sin(c.yaw), k = -Math.cos(c.yaw), dx = this.x - c.x, dz = this.z - c.z, a = dx * s + dz * k, o = -dx * k + dz * s, hl = c.len / 2 + 0.4, hw = 0.95 + 0.35;
      if (Math.abs(a) < hl && Math.abs(o) < hw) { if (hw - Math.abs(o) < hl - Math.abs(a)) this.push(-k * Math.sign(o), s * Math.sign(o), hw - Math.abs(o)); else this.push(s * Math.sign(a), k * Math.sign(a), hl - Math.abs(a)); }
    }
    const shore = this.city.shore; // the sea wall
    if (!inside(shore, this.x, this.z)) { let bd = 1e9, bp = null; shore.forEach((p, i) => { const h = toSegment(this.x, this.z, p, shore[(i + 1) % shore.length]); if (h.d < bd) { bd = h.d; bp = p; const q = shore[(i + 1) % shore.length], l = Math.hypot(q.x - p.x, q.z - p.z); this.edge = [-(q.z - p.z) / l, (q.x - p.x) / l]; } }); if (bp) this.push(...this.edge, bd + 0.3); }
    if (inWater(this.x, this.z, 1.2)) { this.x -= Math.sin(this.yaw) * this.v * dt * 2; this.z += Math.cos(this.yaw) * this.v * dt * 2; this.v *= -0.2; }
  }
  bridge() {
    if (this.deck) {
      const s = this.deck, q = this.along(s, this.x, this.z), lim = s.half - 0.7;
      if (Math.abs(q.o) > lim) { const d = Math.abs(q.o) - lim, k = -Math.sign(q.o); this.push(-s.dz * k, s.dx * k, d); }
      if (q.t < 0) this.deck = null;
      else if (q.t > 0.985) { this.x -= s.dx * (q.t - 0.985) * s.len; this.z -= s.dz * (q.t - 0.985) * s.len; this.v = Math.min(this.v, 0.5); this.events.push(['end', 1]); }
      return;
    }
    for (const s of SPANS) { const q = this.along(s, this.x, this.z); if (q.t > 0 && q.t < 0.02 && Math.abs(q.o) < s.half) this.deck = s; }
  }
}
