import test from 'node:test';
import assert from 'node:assert/strict';
import { R, RING, toPlane, toSphere } from '../src/js/ground.js';
import { AHEAD, ASIDE, DONE, GRAB, STRIKE, EDGE, ESCAPE, FAST, G, HOLD, Journey, LAUNCH, STEP, gravity, hands } from '../src/js/journey.js';
import { dist, dot, len, norm, rng, scale, set, square, facing, vec } from '../src/js/math.js';
import { ground, play } from './pilot.js';

const landed = (on) => {
  const j = new Journey(ground, on);
  toSphere(j.pos, 0, 0, R + ground.height(0, 0) + 0.5);
  set(j.vel, 0, 0, 0);
  j.axes();
  j.measure();
  j.hold();
  const h = hands();
  for (let i = 0; i < 2400 && j.mode !== 'moon'; i++) j.step(h);
  for (let i = 0; i < 400; i++) j.step(h);
  return j;
};
const toRing = (on) => {
  const j = landed(on);
  toSphere(j.pos, RING.u, RING.v, R + ground.height(RING.u, RING.v));
  set(j.vel, 0, 0, 0);
  j.measure();
  return j;
};

test('gravity falls with the square of the distance and is 1.62 on the ground', () => {
  assert.equal(gravity(R).toFixed(2), '1.62');
  assert.ok(Math.abs(gravity(2 * R) - G / 4) < 1e-9);
});

test('in space the body keeps going when nothing pushes', () => {
  const j = new Journey(ground), before = [...j.vel], from = [...j.pos], h = hands();
  for (let i = 0; i < 600; i++) j.step(h);
  assert.ok(dist(j.vel, before) < 0.2, 'only the faint pull of the Moon changes the speed');
  assert.ok(Math.abs(dist(j.pos, from) - 5 * len(before)) < 1);
});

test('thrust is gentle, has a limit, and turning goes on for a moment', () => {
  const j = new Journey(ground), h = hands();
  h.push = 1;
  for (let i = 0; i < 120; i++) j.step(h);
  assert.ok(len(j.vel) < 20, 'one second of thrust is a nudge');
  scale(j.pos, j.pos, -1);
  scale(j.fwd, j.pos, 1 / len(j.pos));
  h.push = 0;
  h.turn = 1;
  for (let i = 0; i < 120; i++) j.step(h);
  const before = [...j.fwd];
  h.turn = 0;
  for (let i = 0; i < 30; i++) j.step(h);
  assert.ok(dot(before, j.fwd) < 0.9999, 'still turning');
  h.push = 1;
  for (let i = 0; i < 120 * 90; i++) {
    j.step(h);
    assert.ok(len(j.vel) <= FAST + 1e-6);
  }
});

test('from every side, at any speed, the Moon takes hold and sets you down softly near the site', () => {
  const r = rng(8);
  for (let k = 0; k < 24; k++) {
    const j = new Journey(ground), a = norm(vec(), [r() - 0.5, k === 0 ? -1 : r() - 0.5, r() - 0.5]);
    scale(j.pos, a, HOLD * 1.01);
    const side = square(vec(), [r() - 0.5, r() - 0.5, r() - 0.5], a);
    for (let i = 0; i < 3; i++) j.vel[i] = -a[i] * (20 + r() * 280) + side[i] * r() * 200;
    facing(j.q, norm(vec(), side), a);
    j.axes();
    j.measure();
    let hit = 0, t = 0;
    j.on = (what, x) => {
      if (what === 'landed') hit = x;
    };
    for (const h = hands(); j.mode !== 'moon' && t < 150; t += STEP) j.step(h);
    assert.equal(j.mode, 'moon', `case ${k} never landed: ${j.mode} at ${Math.round(j.alt)} m`);
    assert.ok(hit < 6, `case ${k} hit the ground at ${hit.toFixed(1)} m/s`);
    assert.ok(Math.hypot(j.u, j.v) < 90, `case ${k} came down ${Math.round(Math.hypot(j.u, j.v))} m away`);
    assert.ok(t > 12, `case ${k} fell in ${t.toFixed(0)} s, too fast to read the formula`);
  }
});

test('a hop lasts as long as lunar gravity says', () => {
  const j = landed(), h = hands();
  h.jump = true;
  j.step(h);
  assert.ok(j.air);
  let t = 0, top = 0;
  for (; j.air && t < 20; t += STEP) {
    j.step(h);
    top = Math.max(top, j.alt);
  }
  assert.ok(Math.abs(t - (2 * 2.9) / G) < 0.35, `${t} s`);
  assert.ok(Math.abs(top - (2.9 * 2.9) / (2 * G)) < 0.3, `${top} m`);
  assert.ok(Math.abs(j.alt) < 0.02);
});

test('a stride pushed in time carries further, and one out of time does not', () => {
  const run = (when) => {
    const j = landed(), h = hands();
    let best = 0;
    for (let i = 0; i < 120 * 14; i++) {
      h.run = 1;
      h.jump = j.air && when(j);
      j.step(h);
      best = Math.max(best, len(j.vel));
    }
    return { best, good: j.good, strides: j.strides };
  };
  const none = run(() => false), timed = run((j) => j.mark.t < 0.2), early = run((j) => j.mark.t > 0.6 && j.mark.t < 0.8);
  assert.equal(none.good, 0);
  assert.ok(none.strides >= 7 && none.best < 4.2, `${none.best} m/s without rhythm`);
  assert.ok(timed.good >= 4 && timed.best > 8, `${timed.best} m/s in rhythm`);
  assert.equal(early.good, 0, 'pressing too early does not count');
});

test('boots never sink and never hang while running over the site', () => {
  const j = landed(), h = hands(), r = rng(3);
  for (let i = 0; i < 120 * 60; i++) {
    h.run = 1;
    if (i % 200 === 0) h.turn = r() * 2 - 1;
    j.step(h);
    assert.ok(j.alt > -0.05, `sunk ${j.alt} m`);
    if (!j.air) assert.ok(j.alt < 0.05, `hangs ${j.alt} m`);
    assert.ok(j.alt < 12);
  }
});

test('only the ring lets go, and only after a full crouch', () => {
  const press = (j, seconds) => {
    const h = hands();
    h.jump = true;
    for (let t = 0; t < seconds; t += STEP) j.step(h);
    h.jump = false;
    j.step(h);
    j.step(h);
    return j;
  };
  assert.equal(press(landed(), 3).mode, 'moon', 'outside the ring');
  assert.equal(press(toRing(), 0.6).mode, 'moon', 'a short crouch is a hop');
  assert.equal(press(toRing(), 2).mode, 'launch');
});

test('a runner at full speed can stop inside the ring', () => {
  for (const flow of [0, 0.5, 1]) {
    const j = toRing(), h = hands(), way = set(vec(), 0.5657, 0, -0.8246);
    toSphere(j.pos, RING.u - way[0] * 30, RING.v - way[2] * 30, R + ground.height(RING.u - way[0] * 30, RING.v - way[2] * 30));
    j.measure();
    square(j.head, way, norm(vec(), j.pos));
    scale(j.vel, j.head, 3.3 + flow * 6.3);
    let t = 0;
    for (; t < 40 && !(j.ring < RING.r && !j.air); t += STEP) {
      j.flow = flow;
      h.run = j.ring < RING.r ? 0 : 1;
      j.step(h);
      if (j.ring > 45) break;
    }
    assert.ok(j.ring < RING.r, `ran through at flow ${flow}: ${j.ring.toFixed(1)} m`);
  }
});

test('the jump is fast enough never to fall back', () => {
  assert.ok(LAUNCH > ESCAPE * 1.2);
  const j = toRing(), h = hands();
  h.jump = true;
  for (let i = 0; i < 300; i++) j.step(h);
  h.jump = false;
  let last = 0;
  for (let i = 0; i < 120 * 60; i++) {
    j.step(h);
    if (i > 5) assert.ok(j.r > last);
    last = j.r;
  }
  assert.equal(j.mode, 'drift');
});

test('the flag is lifted, struck into the ground, stays, and can be taken back', () => {
  const said = [], j = landed(), h = hands();
  j.on = (what) => said.push(what);
  const go = (seconds) => {
    for (let t = 0; t < seconds; t += STEP) j.step(h);
  };
  h.plant = true;
  j.step(h);
  assert.equal(h.plant, false, 'one press, one flag, however many steps a frame has');
  assert.equal(j.flag.planted, false, 'the hands lift it first');
  const at = [j.u, j.v];
  h.run = 1;
  go(STRIKE);
  assert.ok(j.flag.planted);
  assert.ok(Math.hypot(j.u - at[0], j.v - at[1]) < 0.05, 'the feet stay while the hands work');
  assert.ok(Math.abs(Math.hypot(j.u - j.flag.u, j.v - j.flag.v) - Math.hypot(AHEAD, ASIDE)) < 0.02);
  h.run = 0;
  go(DONE - STRIKE + 0.1);
  assert.equal(j.work, null);
  go(1.5);
  h.plant = true;
  j.step(h);
  assert.ok(j.flag.planted, 'the hands close on it first');
  go(GRAB);
  assert.equal(j.flag.planted, false);
  go(1.2);
  assert.equal(j.work, null);
  assert.deepEqual(said.filter((w) => ['lift', 'planted', 'taken'].includes(w)), ['lift', 'planted', 'taken']);
});

test('a second press while the flag is planted does not pull it out again', () => {
  const j = landed(), h = hands();
  for (let t = 0; t < 6; t += STEP) {
    if (t < DONE - 0.1) h.plant = true;
    j.step(h);
  }
  assert.ok(j.flag.planted && !j.work);
});

test('running, turning or jumping, the flag still goes in right before a body that stands', () => {
  for (const { run = 1, beat = false, turn = 0, jump = false } of [{}, { beat: true }, { turn: 1 }, { jump: true }, { run: 0, turn: 1, jump: true }]) {
    const j = landed(), h = hands(), how = JSON.stringify({ run, beat, turn, jump });
    for (let t = 0; t < 8 || (run && !j.air); t += STEP) {
      h.run = run;
      h.jump = beat && j.air && j.mark.t < 0.2;
      j.step(h);
    }
    h.plant = true;
    for (let t = 0; t < 8 && !j.flag.planted; t += STEP) {
      Object.assign(h, { run, turn, turned: turn * 0.01, jump: jump && t % 0.3 < 0.15 });
      j.step(h);
      if (j.work) assert.ok(!j.air, `off the ground at work: ${how}`);
    }
    assert.ok(j.flag.planted, how);
    assert.ok(Math.abs(Math.hypot(j.u - j.flag.u, j.v - j.flag.v) - Math.hypot(AHEAD, ASIDE)) < 0.06, `${Math.hypot(j.u - j.flag.u, j.v - j.flag.v).toFixed(2)} m away: ${how}`);
    assert.ok(Math.hypot(...j.head.map((x, i) => x - j.flag.turn[i])) < 0.02, `turned away from it: ${how}`);
  }
});

test('leaving ends all work, so that a flag left behind stays there', () => {
  const j = landed(), h = hands();
  j.flag.planted = true;
  j.work = { t: 0, take: true };
  j.go();
  assert.equal(j.work, null);
  play(60, { j, how: () => {}, each: () => j.mode !== 'drift' });
  assert.ok(j.flag.planted);
  assert.equal(h.plant, false);
});

test('far from a planted flag the key does nothing, and does not stop a runner', () => {
  const j = landed(), h = hands();
  j.flag.planted = true;
  j.flag.u = j.u + 50;
  h.run = 1;
  for (let t = 0; t < 4; t += STEP) j.step(h);
  h.plant = true;
  const from = j.strides;
  for (let t = 0; t < 6; t += STEP) j.step(h);
  assert.ok(j.strides > from + 1 && !j.work && j.flag.planted);
});

test('the whole loop goes round twice', () => {
  const seen = [];
  const j = new Journey(ground, (what) => ['fall', 'moon', 'launch', 'drift'].includes(what) && seen.push(what));
  play(420, { j, each: () => seen.length < 8 });
  assert.deepEqual(seen, ['fall', 'moon', 'launch', 'drift', 'fall', 'moon', 'launch', 'drift']);
});

test('no input can break the world', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const r = rng(seed), j = new Journey(ground);
    if (seed > 2) Object.assign(j, { pos: [...landed().pos] }), j.measure(), j.hold();
    let next = 0;
    play(120, {
      j,
      how: (_, h) => {
        if (next-- > 0) return;
        next = r() * 50;
        Object.assign(h, { turn: r() * 2 - 1, tip: r() * 2 - 1, push: r() > 0.5 ? 1 : 0, brake: r() > 0.8 ? 1 : 0, run: r(), jump: r() > 0.5, plant: r() > 0.7, turned: (r() - 0.5) * 2, tipped: (r() - 0.5) * 2 });
      },
      each: (t, cam) => {
        const all = [...j.pos, ...j.vel, ...j.q, ...cam.eye, ...cam.q];
        assert.ok(all.every(Number.isFinite), `seed ${seed}, ${t} s`);
        assert.ok(j.r < EDGE * 1.3 && j.alt > -0.1, `seed ${seed}, ${t} s: ${j.mode}, r ${j.r}, alt ${j.alt}`);
        assert.ok(Math.abs(dot(j.fwd, j.up)) < 1e-6);
      },
    });
  }
});

test('places on the plane and on the globe agree', () => {
  const p = vec(), uv = [0, 0];
  for (const [u, v] of [[0, 0], [118, -172], [-900, 40], [2500, 2500]]) {
    toPlane(uv, toSphere(p, u, v, R + 12));
    assert.ok(Math.hypot(uv[0] - u, uv[1] - v) < 1e-6);
    assert.ok(Math.abs(len(p) - R - 12) < 1e-9);
  }
});

test('the ring lies level and in the open', () => {
  const mid = ground.height(RING.u, RING.v);
  for (let a = 0; a < 6.3; a += 0.3) assert.ok(Math.abs(ground.height(RING.u + Math.cos(a) * 6, RING.v + Math.sin(a) * 6) - mid) < 0.25);
  assert.ok(ground.map.every((h) => Math.abs(h) < 110));
});
