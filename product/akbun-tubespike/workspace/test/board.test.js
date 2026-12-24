import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { formatAge, formatRatio, formatViews, pageNumbers, selectVideos, updatedAt } from '../src/lib/board.js';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const ago = (hours) => new Date(NOW - hours * 3_600_000).toISOString();
const a = { id: 'a', views: 100, baseline: 10, format: 'long', publishedAt: ago(12) };
const b = { id: 'b', views: 900, baseline: 300, format: 'long', publishedAt: ago(100) };
const c = { id: 'c', views: 500, baseline: 10, format: 'short', publishedAt: ago(1) };
const board = {
  categories: { x: { updatedAt: ago(5), videos: [a, c] }, y: { updatedAt: ago(2), videos: [b, a] } },
};
const select = (filters) =>
  selectVideos(board, { category: 'all', days: 7, format: 'long', sort: 'ratio', ...filters }, NOW).map((v) => v.id).join('');

test('filters and sorting', () => {
  assert.equal(select({}), 'ab'); // "a" sits in two fields and shows once
  assert.equal(select({ sort: 'views' }), 'ba');
  assert.equal(select({ days: 1 }), 'a');
  assert.equal(select({ format: 'short' }), 'c');
  assert.equal(select({ format: 'all' }), 'cab');
  assert.equal(select({ category: 'y', sort: 'recent' }), 'ab');
  assert.equal(select({ category: 'not-collected-yet' }), '');
});

test('a video found in two fields shows its newest numbers', () => {
  const twice = {
    categories: {
      fresh: { updatedAt: ago(1), videos: [{ ...a, views: 500 }] },
      stale: { updatedAt: ago(8), videos: [a] },
    },
  };
  const [shown] = selectVideos(twice, { category: 'all', days: 7, format: 'long', sort: 'ratio' }, NOW);
  assert.equal(shown.views, 500);
});

test('the shown time is the oldest one', () => {
  assert.equal(updatedAt(board, 'all').toISOString(), ago(5));
  assert.equal(updatedAt(board, 'none'), null);
});

test('numbers read the way Korean readers count, and never round up', () => {
  assert.equal(formatViews(9_999), '9,999회');
  assert.equal(formatViews(12_999), '1.2만회');
  assert.equal(formatViews(99_999_999), '9,999만회');
  assert.equal(formatViews(123_000_000), '1.2억회');
  assert.equal(formatRatio(9.99), '9.9배');
  assert.equal(formatRatio(1754.5), '1,754배');
  assert.equal(formatAge(ago(0.5), NOW), '방금 전');
  assert.equal(formatAge(ago(23), NOW), '23시간 전');
  assert.equal(formatAge(ago(49), NOW), '2일 전');
});

test('page numbers stay around the current page and inside the range', () => {
  assert.deepEqual(pageNumbers(1, 1), [1]);
  assert.deepEqual(pageNumbers(2, 3), [1, 2, 3]);
  assert.deepEqual(pageNumbers(1, 50), [1, 2, 3, 4, 5]);
  assert.deepEqual(pageNumbers(25, 50), [23, 24, 25, 26, 27]);
  assert.deepEqual(pageNumbers(50, 50), [46, 47, 48, 49, 50]);
});

test('no source file grows past 1000 lines', () => {
  const root = new URL('../', import.meta.url);
  for (const directory of ['src', 'worker', 'scripts', 'test']) {
    for (const file of readdirSync(new URL(directory, root), { recursive: true })) {
      if (!/\.(js|astro|css)$/.test(file)) continue;
      const lines = readFileSync(new URL(`${directory}/${file}`, root), 'utf8').split('\n').length;
      assert.ok(lines <= 1000, `${directory}/${file} has ${lines} lines; split it`);
    }
  }
});
