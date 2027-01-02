'use strict';

const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/time.js');

// The same rates the Rust crate runs its tests over, because the project file
// passes between the two and a rate the page rounds differently is a clip that
// moves when it is saved.
const RATES = T.STANDARD_RATES;

test('the broadcast rates are ratios rather than decimals', () => {
  assert.deepStrictEqual(T.ntsc(30), { num: 30000, den: 1001 });
  assert.deepStrictEqual(T.ntsc(24), { num: 24000, den: 1001 });
  assert.deepStrictEqual(T.ntsc(60), { num: 60000, den: 1001 });
});

test('a rate is reduced, so the same rate is one value', () => {
  assert.deepStrictEqual(T.rate(60000, 2002), T.ntsc(30));
  assert.deepStrictEqual(T.rate(60, 2), T.fps(30));
  // Nothing usable in the file: opening it matters more than refusing it.
  assert.deepStrictEqual(T.rate(0, 0), T.fps(30));
});

test('every offered rate reads and writes the way people write it', () => {
  const expected = ['23.976', '24', '25', '29.97', '30', '50', '59.94', '60'];
  RATES.forEach((rate, index) => {
    assert.strictEqual(T.rateLabel(rate), expected[index]);
    assert.deepStrictEqual(T.parseRate(expected[index]), rate);
    assert.deepStrictEqual(T.parseRate(T.rateRatio(rate)), rate);
  });
  assert.strictEqual(T.rateRatio(T.ntsc(30)), '30000/1001');
});

test('a decimal frame rate snaps back to the ratio it meant', () => {
  assert.deepStrictEqual(T.nearestRate(29.97), T.ntsc(30));
  assert.deepStrictEqual(T.nearestRate(23.976), T.ntsc(24));
  assert.deepStrictEqual(T.nearestRate(30), T.fps(30));
  assert.deepStrictEqual(T.nearestRate(0), T.fps(30));
});

test('milliseconds go in and the nearest frame comes out', () => {
  assert.strictEqual(T.framesFromMillis(1000, T.fps(30)), 30);
  assert.strictEqual(T.framesFromMillis(1000, T.ntsc(30)), 30);
  assert.strictEqual(T.framesFromMillis(1001, T.ntsc(30)), 30);
  assert.strictEqual(T.framesFromMillis(0, T.ntsc(24)), 0);
  assert.strictEqual(T.framesFromMillis(-1000, T.fps(25)), -25);
});

test('seconds keep their fraction, because a media clock is not on a frame', () => {
  assert.strictEqual(T.framesToSeconds(30, T.fps(30)), 1);
  assert.ok(Math.abs(T.framesToSeconds(30, T.ntsc(30)) - 1.001) < 1e-9);
  assert.ok(Math.abs(T.secondsToFrames(1.001, T.ntsc(30)) - 30) < 1e-9);
});

test('rescaling is exact when the rates divide', () => {
  assert.strictEqual(T.rescale(90, T.fps(30), T.fps(60)), 180);
  assert.strictEqual(T.rescale(180, T.fps(60), T.fps(30)), 90);
  // 23.976 runs slower, so a thousand of its frames is a thousand and one of 24.
  assert.strictEqual(T.rescale(1000, T.ntsc(24), T.fps(24)), 1001);
});

test('rescaling holds the instant still on every pair of rates', () => {
  for (const from of RATES) {
    for (const to of RATES) {
      const moved = T.rescale(600, from, to);
      const error = Math.abs(T.framesToSeconds(moved, to) - T.framesToSeconds(600, from));
      assert.ok(
        error <= 0.5 / T.rateToNumber(to) + 1e-9,
        `${T.rateLabel(from)} to ${T.rateLabel(to)} moved by ${error}`
      );
    }
  }
});

test('timecode counts frames, which is what a two frame trim is visible in', () => {
  assert.strictEqual(T.formatTimecode(0, T.fps(30)), '00:00:00:00');
  assert.strictEqual(T.formatTimecode(45, T.fps(30)), '00:00:01:15');
  assert.strictEqual(T.formatTimecode(30 * 60 * 60, T.fps(30)), '01:00:00:00');
  // Non drop: 29.97 counts thirty frames to the timecode second.
  assert.strictEqual(T.formatTimecode(30, T.ntsc(30)), '00:00:01:00');
  assert.strictEqual(T.formatTimecode(23, T.ntsc(24)), '00:00:00:23');
  assert.strictEqual(T.formatTimecode(24, T.ntsc(24)), '00:00:01:00');
});
