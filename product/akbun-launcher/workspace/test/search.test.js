const test = require('node:test');
const assert = require('node:assert');
const { rank, calc } = require('../src/search.js');

const apps = ['Visual Studio Code', 'Safari', 'System Settings', 'Calculator', 'Calendar', 'Slack'].map((name) => ({ name }));
const names = (q) => rank(apps, q).map((a) => a.name);

test('prefix beats word prefix beats substring', () => {
  assert.deepStrictEqual(names('s').slice(0, 3), ['Slack', 'Safari', 'System Settings']);
  assert.deepStrictEqual(names('set'), ['System Settings']);
});

test('initials and letters in order match', () => {
  assert.deepStrictEqual(names('vsc'), ['Visual Studio Code']);
  assert.deepStrictEqual(names('clc'), ['Calculator']);
});

test('empty query shows nothing', () => {
  assert.deepStrictEqual(rank(apps, '  '), []);
});

test('calc handles precedence, power and parentheses', () => {
  assert.strictEqual(calc('1 + 2 * 3'), 7);
  assert.strictEqual(calc('(1 + 2) * 3'), 9);
  assert.strictEqual(calc('2^3^2'), 512);
  assert.strictEqual(calc('-2^2'), -4);
  assert.strictEqual(calc('0.1+0.2'), 0.3);
  assert.strictEqual(calc('10 % 4'), 2);
});

test('calc ignores non arithmetic and broken input', () => {
  for (const q of ['safari', '42', '-5', '1/0', '(1+2', '1+', '1..2+3']) {
    assert.strictEqual(calc(q), null, q);
  }
});
