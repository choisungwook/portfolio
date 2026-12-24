import test from 'node:test';
import assert from 'node:assert/strict';
import { H, Stance, W, measure } from '../src/js/body.js';
import { rng } from '../src/js/math.js';

const noise = rng(5);
/** A room with a window and a sofa, a camera with grain, and perhaps somebody in it. */
function picture(who, light = 1) {
  const a = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let c = x > 45 && y < 20 ? [210, 220, 230] : y > 36 ? [110, 84, 66] : [150 + x * 0.4, 146, 138];
      if (who) {
        // Leaning turns the body about the feet; in the raw picture it goes the other way.
        const { lean = 0, crouch = 0, arms = false, x: fx = 32 } = who;
        const tall = 34 * (1 - crouch * 0.3);
        const v = (45 - y) / tall;
        const mid = fx - Math.tan(lean) * (45 - y);
        const half = v < 0 || v > 1 ? 0 : v > 0.84 ? 2.6 : v > 0.45 ? 4.6 : 3.6;
        if (Math.abs(x - mid) < half) c = v > 0.84 ? [205, 160, 130] : v > 0.45 ? [180, 60, 40] : [40, 45, 80];
        if (arms && v > 0.7 && v < 1.28 && Math.abs(Math.abs(x - mid) - 5) < 1.6) c = [180, 60, 40];
      }
      const g = (noise() - 0.5) * 9;
      a.set([(c[0] + g) * light, (c[1] + g) * light, (c[2] + g) * light, 255], (y * W + x) * 4);
    }
  return a;
}
const DT = 1 / 30;
const show = (s, who, seconds, light) => {
  let jumps = 0;
  for (let t = 0; t < seconds; t += DT) {
    s.see(picture(who, light), DT);
    if (s.out.jump) jumps++;
  }
  return jumps;
};
function ready() {
  const s = new Stance();
  show(s, null, 2.4);
  assert.equal(s.stage, 'find');
  show(s, {}, 1);
  assert.equal(s.stage, 'ride');
  return s;
}

test('remembers the empty room, then finds you', () => {
  ready();
});

test('does not take somebody walking about for the empty room', () => {
  const s = new Stance();
  for (let i = 0; i < 90; i++) s.see(picture({ x: 14 + (i % 36) }), DT);
  assert.equal(s.stage, 'empty');
});

test('leaning turns, to the side you see yourself lean', () => {
  const s = ready();
  show(s, { lean: 0.22 }, 0.6);
  assert.ok(s.out.steer > 0.5, `right: ${s.out.steer}`);
  show(s, { lean: -0.22 }, 0.8);
  assert.ok(s.out.steer < -0.5, `left: ${s.out.steer}`);
  show(s, {}, 0.8);
  assert.ok(Math.abs(s.out.steer) < 0.15, `upright: ${s.out.steer}`);
});

test('bent knees tuck, and do not turn', () => {
  const s = ready();
  show(s, { crouch: 0.9 }, 0.8);
  assert.ok(s.out.tuck > 0.5);
  assert.ok(Math.abs(s.out.steer) < 0.25);
});

test('both arms up is one jump, however long they stay there', () => {
  const s = ready();
  assert.equal(show(s, { arms: true }, 1.5), 1);
  assert.ok(s.out.held > 1.2);
  show(s, {}, 0.6);
  assert.equal(show(s, { arms: true }, 0.4), 1);
});

test('a camera that darkens by itself changes nothing', () => {
  const s = ready();
  show(s, {}, 1, 0.8);
  assert.ok(Math.abs(s.out.steer) < 0.2, `${s.out.steer}`);
  assert.ok(!s.out.armsUp);
});

test('notices when you walk off', () => {
  const s = ready();
  show(s, { lean: 0.2 }, 0.5);
  show(s, null, 2);
  assert.ok(s.gone);
  assert.equal(s.out.steer, 0);
});

test('an upright bar does not lean', () => {
  const m = new Uint8Array(W * H);
  for (let y = 8; y < 44; y++) for (let x = 30; x < 35; x++) m[y * W + x] = 1;
  assert.ok(Math.abs(measure(m).lean) < 0.01);
});
