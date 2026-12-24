import test from 'node:test';
import assert from 'node:assert/strict';
import { Body } from '../src/js/body.js';
import { Fingers } from '../src/js/fingers.js';
import { Pace } from '../src/js/pace.js';

test('a second finger jumps and leaves the steering alone', () => {
  const f = new Fingers();
  f.down(1, 80, 300, 0);
  f.move(1, 120, 300);
  f.down(2, 320, 300, 1000);
  f.move(1, 125, 300);
  assert.equal(f.steering.dx, 45);
  assert.equal(f.up(2, 1100), true);
  assert.equal(f.steering.dx, 45);
  assert.equal(f.up(1, 1200), false);
  assert.equal(f.steering, undefined);
});

test('a drag or a long press is not a tap', () => {
  const f = new Fingers();
  f.down(1, 0, 0, 0);
  f.move(1, 20, 0);
  assert.equal(f.up(1, 100), false);
  f.down(1, 0, 0, 0);
  assert.equal(f.up(1, 300), false);
});

test('a quick flick up jumps like a tap, and a slow or a slanted one steers', () => {
  const f = new Fingers();
  const draw = (dx, dy, ms) => {
    f.down(1, 100, 400, 0);
    f.move(1, 100 + dx, 400 + dy);
    return f.up(1, ms);
  };
  assert.equal(draw(6, -70, 180), true);
  assert.equal(draw(6, -70, 600), false);
  assert.equal(draw(80, -70, 180), false);
  assert.equal(draw(0, 70, 180), false);
});

test('the picture gets coarser when frames are slow and comes back after', () => {
  const p = new Pace();
  for (let i = 0; i < 40; i++) p.frame(0.03);
  const low = p.scale;
  assert.ok(low < 1);
  for (let i = 0; i < 6000; i++) p.frame(0.0166);
  assert.equal(p.scale, 1);
});

test('a computer that is only fast enough for less settles down', () => {
  const p = new Pace();
  let changes = 0;
  for (let i = 0, was = 1; i < 60 * 600; i++) {
    p.frame(p.scale > 0.9 ? 0.03 : 0.0166);
    if (i > 60 * 300 && p.scale !== was) changes++;
    was = p.scale;
  }
  assert.ok(changes <= 4, `${changes}`);
});

test('the body control says when nobody is there, but only while the camera is on', () => {
  const b = new Body(() => {});
  Object.assign(b.stance, { stage: 'ride', lost: 2 });
  assert.equal(b.gone, false);
  b.live = true;
  assert.equal(b.gone, true);
});

test('a camera that cannot play is let go, and asking twice opens it once', async () => {
  let asked = 0, stopped = 0;
  const stream = { getTracks: () => [{ stop: () => stopped++ }], getVideoTracks: () => [new EventTarget()] };
  const media = { getUserMedia: async () => (asked++, stream) };
  Object.defineProperty(navigator, 'mediaDevices', { value: media, configurable: true });
  globalThis.document = { createElement: () => ({ play: async () => { throw new Error('no'); } }) };
  const b = new Body(() => {});
  const first = b.open();
  assert.equal(b.open(), first);
  await assert.rejects(first);
  assert.deepEqual([asked, stopped, b.live], [1, 1, false]);
  delete globalThis.document;
});

test('a picture from the camera that stands still lets go of the steering', () => {
  const b = new Body(() => {});
  let played = 0;
  Object.assign(b, { live: true, last: 1000, seen: 3, video: { readyState: 4, currentTime: 3, paused: true, play: async () => void played++ } });
  b.stance.stage = 'ride';
  b.stance.out.steer = 1;
  b.update(1300);
  assert.equal(b.stance.out.steer, 1, 'a late frame is no reason yet');
  b.update(1700);
  assert.equal(b.stance.out.steer, 0);
  b.update(2400);
  assert.ok(b.gone);
  b.resume();
  assert.equal(played, 1);
});
