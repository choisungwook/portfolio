// Cars that keep to their lanes and the lights, and people who walk round their block.
import { Instances, uploadMesh } from './gl.js';
import { person } from './models.js';
import { inset } from './geo.js';
import { hasSignal, signalAt, rgb } from './plan.js';
import { KERB } from './world.js';
import { rng, clamp, lerp, damp, wrapAngle } from './math.js';
import T from '../design/tokens.json' with { type: 'json' };

const PAINT = T.carPaint.moving.map(rgb), TAXI = rgb(T.carPaint.taxi), WHITE = rgb(T.carPaint.van);
const CROWD = { 'Times Square': 3, Midtown: 2, SoHo: 1.8, Chinatown: 2, 'East Village': 1.4, 'West Village': 1.1, 'Financial District': 1.5, Flatiron: 1.7 };

export class Traffic {
  constructor(gl, city, detail) {
    this.gl = gl; this.city = city; this.detail = detail; this.r = rng(4242); this.cars = []; this.people = [];
    this.bodies = [0, 1, 2].map((k) => [0.026, 0.066].map((s) => new Instances(uploadMesh(gl, person(k, s), true), 64)));
    this.shades = [0, 1, 2].map((k) => new Instances(uploadMesh(gl, person(k, 0.066), true), 64)); // the simple body throws the shadow for both
    this.drawn = [...this.bodies.flat().map((i) => ({ mesh: i.mesh, ghost: true })), ...this.shades.map((i) => ({ mesh: i.mesh, shadow: true }))];
  }
  count(cars, people) { this.nCars = cars; this.nPeople = people; this.cars.length = Math.min(this.cars.length, cars); this.people.length = Math.min(this.people.length, people); }

  // ---------------------------------------------------------------- cars
  /** Where a lane starts and ends between two crossings. dir: 1 from a to b, -1 back. */
  lane(edge, dir, side) {
    const { nodes, edges, roads } = this.city, a = nodes[dir > 0 ? edge.a : edge.b], b = nodes[dir > 0 ? edge.b : edge.a], hx = edge.dx * dir, hz = edge.dz * dir;
    const half = edge.w / 2 - 2.3, off = edge.dir ? (side ? 1 : -1) * Math.min(1.8, half * 0.5) * (edge.w > 9 ? 1 : 0) : Math.max(1.5, half * (side ? 0.7 : 0.32));
    const room = (n) => { let w = 0; for (const o of n.out) if (o.edge !== edge.id) { const k = edges[o.edge]; if (Math.abs(k.dx * edge.dx + k.dz * edge.dz) < 0.9) w = Math.max(w, k.w / 2); } return Math.min(w + 4.6, edge.len * 0.42); };
    const s0 = room(a), s1 = edge.len - room(b), at = (s) => [a.x + hx * s - hz * off, a.z + hz * s + hx * off];
    void roads; return { edge, dir, a, b, hx, hz, len: s1 - s0, p: at(s0), q: at(s1) };
  }
  allowed(edge, dir) { return !edge.dir || edge.dir === dir; }
  next(car) {
    const { edges } = this.city, opts = [];
    for (const o of car.lane.b.out) {
      const e = edges[o.edge]; if (e.id === car.lane.edge.id || e.w < 8) continue;
      const dir = e.a === car.lane.b.id ? 1 : -1; if (!this.allowed(e, dir)) continue;
      const straight = e.dx * dir * car.lane.hx + e.dz * dir * car.lane.hz; if (straight < -0.5) continue;
      opts.push([e, dir, straight > 0.8 ? 5 : 1]);
    }
    if (!opts.length) return null;
    let k = this.r() * opts.reduce((s, o) => s + o[2], 0); const [e, dir] = opts.find((o) => { k -= o[2]; return k <= 0; }) || opts[0];
    return this.lane(e, dir, car.side);
  }
  spawnCar(eye, first) {
    const r = this.r, list = [...this.city.edgeGrid.near(eye[0], eye[2], 240)].filter((e) => e.w >= 9 && e.len > 30); if (!list.length) return;
    for (let tries = 0; tries < 6; tries++) {
      const e = r.pick(list), dir = e.dir || (r() < 0.5 ? 1 : -1), side = r() < 0.5, lane = this.lane(e, dir, side), s = r() * lane.len, x = lerp(lane.p[0], lane.q[0], s / lane.len), z = lerp(lane.p[1], lane.q[1], s / lane.len), d = Math.hypot(x - eye[0], z - eye[2]);
      if (d < (first ? 22 : 110) || d > 260 || lane.len < 8 || this.cars.some((c) => Math.hypot(c.x - x, c.z - z) < 13)) continue;
      const k = r(), kind = k < 0.4 ? 4 : k < 0.6 ? 0 : k < 0.8 ? 1 : k < 0.9 ? 2 : k < 0.95 || e.w < 14 ? 3 : 5;
      this.cars.push({ lane, s, side, x, z, yaw: Math.atan2(lane.hx, -lane.hz), v: 6, top: r.range(8, 12.5), kind, tint: kind === 4 ? TAXI : kind === 2 || kind === 5 ? WHITE : r.pick(PAINT), len: kind === 5 ? 11.6 : 4.8, turn: null, honk: 0 });
      return;
    }
  }
  drive(c, dt, time, rider) {
    const L = c.lane; let goal = c.top, gap = Infinity;
    if (!c.turn) {
      const left = L.len - c.s, end = left - c.len / 2 + 1.5;
      if (hasSignal(this.city, L.b) && signalAt(L.b.x, L.b.z, Math.abs(L.edge.dz) > 0.7, time) !== 'go' && end > -1.5) gap = Math.min(gap, Math.max(0, end));
      if (left < 14) goal = Math.min(goal, c.after && c.after.hx * L.hx + c.after.hz * L.hz > 0.8 ? 9 : 4.5);
    } else goal = Math.min(goal, c.turn.sharp ? 4.5 : 9);
    const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw), see = (x, z, size, wide) => { const dx = x - c.x, dz = z - c.z, along = dx * fx + dz * fz; if (along > 0 && along < 32 && Math.abs(dx * -fz + dz * fx) < wide) { gap = Math.min(gap, Math.max(0, along - c.len / 2 - size)); return true; } return false; };
    for (const o of this.cars) if (o !== c && fx * Math.sin(o.yaw) - fz * Math.cos(o.yaw) > -0.4) see(o.x, o.z, o.len / 2 + 1.4, 1.5);
    const blocked = see(rider.x, rider.z, 2, 1.45);
    if (gap < 40) goal = Math.min(goal, Math.sqrt(Math.max(0, 2 * 2.6 * (gap - 0.6))));
    c.v += clamp(goal - c.v, -7 * dt, 2.2 * dt); if (c.v < 0.05) c.v = 0;
    c.wait = blocked && c.v < 0.4 ? (c.wait || 0) + dt : 0; if (c.wait > 3.5) { c.wait = -4; c.honk = 1; }
    c.s += c.v * dt;
    if (c.turn) {
      const T = c.turn, t = clamp(c.s / T.len), u = 1 - t; c.x = u * u * T.p[0] + 2 * u * t * T.m[0] + t * t * T.q[0]; c.z = u * u * T.p[1] + 2 * u * t * T.m[1] + t * t * T.q[1];
      const dx = u * (T.m[0] - T.p[0]) + t * (T.q[0] - T.m[0]), dz = u * (T.m[1] - T.p[1]) + t * (T.q[1] - T.m[1]); c.yaw = Math.atan2(dx, -dz);
      if (t >= 1) { c.s = 0; c.lane = T.to; c.turn = null; c.after = null; }
      return true;
    }
    if (!c.after) { c.after = this.next(c); if (!c.after) return false; }
    const t = clamp(c.s / L.len); c.x = lerp(L.p[0], L.q[0], t); c.z = lerp(L.p[1], L.q[1], t); c.yaw += wrapAngle(Math.atan2(L.hx, -L.hz) - c.yaw) * Math.min(1, dt * 6);
    if (c.s >= L.len) {
      const N = c.after, det = L.hx * N.hz - L.hz * N.hx, sharp = Math.abs(det) > 0.35, ex = N.p[0] - L.q[0], ez = N.p[1] - L.q[1];
      const k = sharp ? (ex * N.hz - ez * N.hx) / det : 0, m = sharp ? [L.q[0] + L.hx * k, L.q[1] + L.hz * k] : [(L.q[0] + N.p[0]) / 2, (L.q[1] + N.p[1]) / 2];
      c.turn = { p: L.q, q: N.p, m, to: N, sharp, len: Math.max(1, (Math.hypot(ex, ez) + Math.hypot(m[0] - L.q[0], m[1] - L.q[1]) + Math.hypot(N.p[0] - m[0], N.p[1] - m[1])) / 2) }; c.s = 0;
    }
    return true;
  }

  // ---------------------------------------------------------------- people
  loop(b) {
    if (b.walk === undefined) {
      const line = inset(b.curb, 2.3); let total = 0; const at = [0];
      line.forEach((p, i) => { const q = line[(i + 1) % line.length]; total += Math.hypot(q.x - p.x, q.z - p.z); at.push(total); });
      b.walk = line.length >= 3 && total > 60 ? { line, at, total } : null;
    }
    return b.walk;
  }
  along(w, s) { s = ((s % w.total) + w.total) % w.total; let i = 0; while (w.at[i + 1] < s) i++; const p = w.line[i], q = w.line[(i + 1) % w.line.length], l = w.at[i + 1] - w.at[i], t = (s - w.at[i]) / l; return [lerp(p.x, q.x, t), lerp(p.z, q.z, t), (q.x - p.x) / l, (q.z - p.z) / l]; }
  spawnPerson(eye, first) {
    const r = this.r, list = [...this.city.blockGrid.near(eye[0], eye[2], 90)].filter((b) => this.loop(b)); if (!list.length) return;
    for (let i = 0; i < 5; i++) {
      const b = r.pick(list), w = b.walk, s = r() * w.total, [x, z] = this.along(w, s), d = Math.hypot(x - eye[0], z - eye[2]);
      if (d > 100 || d < (first ? 5 : 45)) continue;
      const v = (r() < 0.35 ? 0.001 : r.range(0.85, 1.45)) * (r() < 0.5 ? -1 : 1); this.people.push({ b, s, v, pace: 1, side: Math.abs(v) < 0.1 ? r.pick([-1.1, 0.45]) : r.range(-0.75, 0.45), turn: Math.abs(v) < 0.1 ? r.range(-2, 2) : 0, x, z, yaw: 0, phase: r() * 6.28, kind: r.int(3), seed: r(), size: r.range(0.92, 1.07) }); return;
    }
  }
  walk(p, dt, rider) {
    const dx = rider.x - p.x, dz = rider.z - p.z, d = Math.hypot(dx, dz), [x, z, tx, tz] = this.along(p.b.walk, p.s);
    p.pace = damp(p.pace, Math.abs(p.v) < 0.1 || (d < 1.9 && !p.fast) ? 0.05 : 0.8, 7, dt); p.s += p.v * p.pace * dt;
    if (d < 1.6) { p.push = clamp((p.push || 0) + dt * 2.2, 0, 1); p.pushX = -dx / (d || 1); p.pushZ = -dz / (d || 1); } else p.push = Math.max(0, (p.push || 0) - dt * 0.6);
    p.x = x - tz * p.side + (p.pushX || 0) * p.push * 0.9; p.z = z + tx * p.side + (p.pushZ || 0) * p.push * 0.9;
    const s = Math.sign(p.v); p.yaw += wrapAngle(Math.atan2(tx * s, -tz * s) + p.turn - p.yaw) * Math.min(1, dt * 5); p.phase += Math.abs(p.v) * p.pace * dt * 4.3; p.d = d;
  }

  update(eye, dt, time, rider) {
    const first = !this.seeded || Math.hypot(eye[0] - this.seeded[0], eye[2] - this.seeded[1]) > 300;
    if (first) { this.cars = []; this.people = []; } this.seeded = [eye[0], eye[2]];
    const h = this.hood, crowd = CROWD[h] || 0.8, want = Math.round(Math.min(this.nPeople, this.nPeople * 0.35 * crowd));
    for (let i = 0; i < (first ? 200 : 2) && this.cars.length < this.nCars; i++) this.spawnCar(eye, first);
    for (let i = 0; i < (first ? 300 : 2) && this.people.length < want; i++) this.spawnPerson(eye, first);
    this.cars = this.cars.filter((c) => this.drive(c, dt, time, rider) && Math.hypot(c.x - eye[0], c.z - eye[2]) < 280);
    for (const p of this.people) this.walk(p, dt, rider);
    this.people = this.people.filter((p) => p.d < 115);
  }
  fillCars(eye) { for (const c of this.cars) { if (c.kind === 5) this.detail.bus.place(c.x, 0, c.z, c.yaw); else this.detail.car(c.kind, c.x, 0, c.z, c.yaw, c.tint, (c.x - eye[0]) ** 2 + (c.z - eye[2]) ** 2); } }
  fillPeople() {
    const all = [...this.bodies.flat(), ...this.shades]; for (const i of all) i.clear();
    for (const p of this.people) for (const i of [this.bodies[p.kind][p.d < 13 ? 0 : 1], this.shades[p.kind]]) i.place(p.x, KERB, p.z, p.yaw, p.size, p.size, 1, 1, 1, p.phase, p.pace, p.seed);
    for (const i of all) i.upload(this.gl);
  }
}
