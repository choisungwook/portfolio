'use strict';

const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/editor.js');

function slideWith(...animations) {
  return {
    background: '#ffffff',
    shapes: animations.map((animation, i) => ({ ...L.createShape('rect', i * 100, 0, {}), w: 50, h: 50, ...(animation ? { animation } : {}) })),
  };
}

test('normalizeAnimation keeps valid values and rejects the rest', () => {
  assert.deepStrictEqual(L.normalizeAnimation({ effect: 'fly', order: 2.4, duration: 700, from: 'top' }),
    { effect: 'fly', order: 2, duration: 700, from: 'top' });
  assert.deepStrictEqual(L.normalizeAnimation({ effect: 'fade', order: -1, duration: 'x', from: '"><x' }),
    { effect: 'fade', order: 1, duration: 500, from: 'left' });
  assert.strictEqual(L.normalizeAnimation({ effect: 'spin' }), null);
  assert.strictEqual(L.normalizeAnimation(null), null);
});

test('sanitizeDeck drops a malformed animation from an opened deck', () => {
  const deck = { slides: [slideWith({ effect: 'bogus', order: 1 }, { effect: 'zoom', order: 3 })] };
  L.sanitizeDeck(deck);
  assert.ok(!('animation' in deck.slides[0].shapes[0]));
  assert.strictEqual(deck.slides[0].shapes[1].animation.effect, 'zoom');
});

test('slideClicks is the highest order', () => {
  assert.strictEqual(L.slideClicks(slideWith(null, null)), 0);
  assert.strictEqual(L.slideClicks(slideWith({ effect: 'fade', order: 1 }, { effect: 'fly', order: 3 })), 3);
});

test('renderSlideSvg leaves out later clicks and marks the entering ones', () => {
  const s = slideWith(null, { effect: 'fade', order: 1 }, { effect: 'fly', order: 2 });
  const count = (svg) => (svg.match(/<rect x=/g) || []).length; // the background rect has no x
  assert.strictEqual(count(L.renderSlideSvg(s, {})), 3);
  assert.strictEqual(count(L.renderSlideSvg(s, { build: 0 })), 1);
  const second = L.renderSlideSvg(s, { build: 2, entering: true });
  assert.strictEqual(count(second), 3);
  assert.match(second, /<g data-enter="2">/);
  assert.doesNotMatch(second, /data-enter="1"/);
  assert.doesNotMatch(second, /style=/);
});

test('entranceKeyframes flies in from outside the slide', () => {
  const shape = { ...L.createShape('rect', 100, 200, {}), w: 50, h: 40 };
  const left = L.entranceKeyframes({ ...shape, animation: { effect: 'fly', from: 'left', duration: 300 } }, 1920, 1080);
  assert.strictEqual(left.duration, 300);
  assert.strictEqual(left.keyframes[0].transform, 'translate(-150px, 0px)');
  const bottom = L.entranceKeyframes({ ...shape, animation: { effect: 'fly', from: 'bottom', duration: 300 } }, 1920, 1080);
  assert.strictEqual(bottom.keyframes[0].transform, 'translate(0px, 880px)');
  assert.deepStrictEqual(L.entranceKeyframes({ ...shape, animation: { effect: 'appear' } }, 1920, 1080).keyframes, []);
});
