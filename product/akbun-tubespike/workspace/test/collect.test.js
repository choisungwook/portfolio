import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CATEGORIES } from '../src/lib/categories.js';
import { RUN_EVERY, collect, planRun, updateBoard } from '../worker/collect.js';
import worker from '../worker/index.js';
import { createYoutube } from '../worker/youtube.js';
import { fakeFetch } from './fake-youtube.js';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const DAY = 86_400_000;

test('a run stays inside the free limits', async () => {
  const calls = [];
  const youtube = createYoutube({ key: 'k', fetch: fakeFetch(NOW, calls) });
  const previous = Array.from({ length: 60 }, (_, i) => ({ channelId: `UCold${i}` }));
  const { videos } = await collect(youtube, { query: '경제', searchDays: 7, previous, now: NOW });
  assert.ok(videos.length > 0);
  assert.ok(calls.length <= 48, `${calls.length} requests, Workers Free allows 50 with the KV read and write`);
  assert.ok(videos.some((v) => v.korean === 1) && videos.some((v) => v.korean < 0.3));

  const runsPerDay = DAY / RUN_EVERY;
  const searches = calls.filter((url) => url.pathname.endsWith('/search')).length;
  assert.equal(calls[0].searchParams.get('videoDuration'), 'medium', 'or Shorts crowd out regular videos');
  assert.ok(searches * runsPerDay <= 100 - CATEGORIES.length, 'leaves some searches spare');
  assert.ok(calls.length * runsPerDay <= 3_000, 'the daily cap set in Google Cloud');
});

test('comments are read for unmeasured videos first, until every shown video is measured', async () => {
  let field = { videos: [], shares: {} };
  for (let run = 0; run < 6; run++) {
    const calls = [];
    const known = field.shares;
    const youtube = createYoutube({ key: 'k', fetch: fakeFetch(NOW, calls) });
    field = await collect(youtube, { query: '경제', searchDays: 7, previous: field.videos, known, now: NOW });
    const checked = calls.filter((url) => url.pathname.endsWith('/commentThreads')).map((url) => url.searchParams.get('videoId'));
    const waiting = field.videos.some((video) => video.korean === undefined);
    if (waiting) assert.ok(!checked.some((id) => id in known), 'a video dropped earlier must not take the place of a waiting one');
  }
  assert.ok(field.videos.every((video) => video.korean !== undefined));
  assert.ok(Object.keys(field.shares).length > field.videos.length, 'shares of dropped videos are kept');
});

test('the cron matches the schedule the plan assumes', () => {
  const { triggers } = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url)));
  assert.deepEqual(triggers.crons, [`*/${RUN_EVERY / 60_000} * * * *`]);
});

test('every field is refreshed each round, and every query meets every window', () => {
  const plans = Array.from({ length: CATEGORIES.length * 9 }, (_, i) => planRun(NOW + i * RUN_EVERY));
  assert.equal(new Set(plans.slice(0, CATEGORIES.length).map((p) => p.category.id)).size, CATEGORIES.length);
  assert.equal(new Set(plans.map((p) => `${p.category.id} ${p.query} ${p.searchDays}`)).size, CATEGORIES.length * 9);
});

test('a field that stopped updating or left the list is dropped', () => {
  const [stale, fresh] = CATEGORIES.map((category) => category.id);
  const board = updateBoard(null, stale, { videos: [] }, NOW - 8 * DAY);
  board.categories.gone = { updatedAt: new Date(NOW).toISOString(), videos: [] };
  assert.deepEqual(Object.keys(updateBoard(board, fresh, { videos: [] }, NOW).categories), [fresh]);
});

test('the secret referer is sent only when it is set', async () => {
  let headers;
  const fetch = async (_, init) => {
    headers = init.headers;
    return Response.json({ items: [] });
  };
  await createYoutube({ key: 'k', referer: 'https://x.example/', fetch }).videos(['a']);
  assert.equal(headers.referer, 'https://x.example/');
});

test('the key travels in a header, a missing playlist is skipped and other errors stop the run', async () => {
  let seen;
  const answer = (status, reason = 'quotaExceeded') =>
    createYoutube({
      key: 'secret',
      fetch: async (url, init) => {
        seen = { url, init };
        return Response.json({ error: { errors: [{ reason }] } }, { status });
      },
    });
  assert.deepEqual(await answer(404).playlistVideos('p'), []);
  assert.deepEqual(await answer(403, 'playlistItemsNotAccessible').playlistVideos('p'), []);
  assert.deepEqual(await answer(403, 'commentsDisabled').comments('v'), []);
  await assert.rejects(answer(403).playlistVideos('p'), /403 quotaExceeded/);
  assert.ok(!seen.url.includes('secret'));
  assert.equal(seen.init.headers['x-goog-api-key'], 'secret');
  assert.ok(!('referer' in seen.init.headers));
  assert.throws(() => createYoutube({ key: '' }), /YOUTUBE_API_KEY/);
});

const ctx = { waitUntil: () => {} };

/** Stands in for the edge cache. With `store` false it never hits. */
function useCache(t, store) {
  const saved = new Map();
  globalThis.caches = {
    default: {
      match: async (key) => saved.get(key)?.clone(),
      put: async (key, response) => void (store && saved.set(key, response)),
    },
  };
  t.after(() => delete globalThis.caches);
}

test('worker: repeated requests read KV once, whatever the query string', async (t) => {
  useCache(t, true);
  let reads = 0;
  const get = async () => {
    reads++;
    return '{"categories":{}}';
  };
  const env = { BOARD: { get } };
  for (const query of ['', '?x=1', '?x=2']) {
    const response = await worker.fetch(new Request(`https://x/api/board${query}`), env, ctx);
    assert.deepEqual(await response.json(), { categories: {} });
  }
  assert.equal(reads, 1);
});

test('worker: cron writes the board, the API serves it, and a failed run keeps the old one', async (t) => {
  useCache(t, false);
  const store = new Map();
  const BOARD = {
    get: async (key, type) => (store.has(key) ? (type === 'json' ? JSON.parse(store.get(key)) : store.get(key)) : null),
    put: async (key, value, options) => {
      assert.ok(options.expirationTtl <= 30 * 86_400, 'public statistics may be kept for 30 days at most');
      store.set(key, value);
    },
  };
  const env = { BOARD, YOUTUBE_API_KEY: 'k' };
  const read = async () => (await worker.fetch(new Request('https://x/api/board'), env, ctx)).json();
  assert.deepEqual(await read(), { categories: {} });

  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', fakeFetch(NOW));
  await worker.scheduled({ scheduledTime: NOW }, env);
  const board = await read();
  assert.deepEqual(Object.keys(board.categories), [planRun(NOW).category.id]);

  globalThis.fetch.mock.mockImplementation(async () => new Response('', { status: 500 }));
  await assert.rejects(worker.scheduled({ scheduledTime: NOW }, env));
  assert.deepEqual(await read(), board);

  assert.equal((await worker.fetch(new Request('https://x/api/other'), env)).status, 404);
  assert.equal((await worker.fetch(new Request('https://x/api/board', { method: 'POST' }), env)).status, 405);
});
