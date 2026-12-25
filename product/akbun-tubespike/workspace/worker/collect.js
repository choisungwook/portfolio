// One run refreshes one field. The numbers below keep it at 30 requests. Workers Free
// allows 50 per run, but every response also costs CPU time, which is over the 10 ms limit already:
//   1 search + 1 channels + 20 playlistItems + 8 videos (20 × 20 / 50) = 30
import { CATEGORIES } from '../src/lib/categories.js';
import { findSpikes, pickUploads, toVideo } from './spike.js';

const DAY = 86_400_000;
const CANDIDATES = 50; // most channels one request takes; some fall out by country
const CHANNELS = 20;
const NEW_CHANNELS = 13; // the rest are channels that spiked last time
const UPLOADS = 20;
const SEARCH_DAYS = [2, 7, 30];

export const RUN_EVERY = 30 * 60_000; // must match the cron in wrangler.json
export const KEEP_SECONDS = 7 * 86_400; // YouTube allows 30 days at most for public statistics

/** Which field, search words and window a run at `time` uses. The clock decides, so there is no state to lose. */
export function planRun(time) {
  const tick = Math.floor(time / RUN_EVERY);
  const round = Math.floor(tick / CATEGORIES.length);
  const category = CATEGORIES[tick % CATEGORIES.length];
  return {
    category,
    query: category.queries[round % category.queries.length],
    // Shifts by one every full round of queries, so every query meets every window.
    searchDays: SEARCH_DAYS[(round + Math.floor(round / category.queries.length)) % SEARCH_DAYS.length],
  };
}

export async function collect(youtube, { query, searchDays, previous = [], now }) {
  const found = await youtube.searchChannelIds({
    query,
    publishedAfter: new Date(now - searchDays * DAY).toISOString(),
  });
  const known = previous.map((video) => video.channelId);
  const channelIds = [...new Set([...found.slice(0, NEW_CHANNELS), ...known, ...found])].slice(0, CANDIDATES);
  const playlists = (await youtube.uploadPlaylists(channelIds)).slice(0, CHANNELS);
  const uploads = await Promise.all(playlists.map((id) => youtube.playlistVideos(id)));
  const picked = uploads.flatMap((list) => pickUploads(list, UPLOADS, now));
  const items = await youtube.videos([...new Set(picked.map((video) => video.id))]);
  return findSpikes(items.map(toVideo).filter(Boolean), now);
}

/** Board with one field replaced and every field dropped that is too old or no longer in CATEGORIES. */
export function updateBoard(board, categoryId, videos, now) {
  const categories = { ...board?.categories, [categoryId]: { updatedAt: new Date(now).toISOString(), videos } };
  for (const [id, entry] of Object.entries(categories)) {
    const removed = !CATEGORIES.some((category) => category.id === id);
    if (removed || now - Date.parse(entry.updatedAt) > KEEP_SECONDS * 1000) delete categories[id];
  }
  return { categories };
}
