import { KEEP_SECONDS, collect, planRun, updateBoard } from './collect.js';
import { createYoutube } from './youtube.js';

const KEY = 'board';

export default {
  // Static files are served without running this. Only /api/* and paths that match no file get here.
  async fetch(request, env, ctx) {
    const { origin, pathname } = new URL(request.url);
    if (pathname !== '/api/board') return new Response('Not found', { status: 404 });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET' } });

    // Without the query string, so ?x=1, ?x=2 cannot get past the cache and use up the daily KV reads.
    const cacheKey = origin + pathname;
    const cached = await caches.default.match(cacheKey);
    if (cached) return cached;

    const board = await env.BOARD.get(KEY, 'stream');
    const response = new Response(board ?? '{"categories":{}}', {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'public, max-age=300',
        'x-content-type-options': 'nosniff',
      },
    });
    ctx.waitUntil(caches.default.put(cacheKey, response.clone()));
    return response;
  },

  // A failed run throws before the write, so the page keeps the previous data and the error shows in Workers Logs.
  async scheduled(event, env) {
    const now = event.scheduledTime;
    const { category, query, searchDays } = planRun(now);
    const board = await env.BOARD.get(KEY, 'json');
    const field = await collect(createYoutube({ key: env.YOUTUBE_API_KEY, referer: env.YOUTUBE_REFERER }), {
      query,
      searchDays,
      previous: board?.categories[category.id]?.videos,
      known: Object.assign({}, ...Object.values(board?.categories ?? {}).map((entry) => entry.shares)),
      now,
    });
    await env.BOARD.put(KEY, JSON.stringify(updateBoard(board, category.id, field, now)), {
      expirationTtl: KEEP_SECONDS,
    });
    console.log(`${category.id} "${query}" ${searchDays}d: ${field.videos.length} videos`);
  },
};
