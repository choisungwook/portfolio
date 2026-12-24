// One run refreshes one field. The numbers below keep it at 48 requests or fewer,
// because Workers Free allows 50 per run and the KV read and write may count too:
//   1 search + 1 channels + 20 playlistItems + 8 videos (20 × 20 / 50) + 18 commentThreads = 48
import { CATEGORIES } from '../src/lib/categories.js';
import { findSpikes, keepBest, koreanShare, pickUploads, toVideo } from './spike.js';

const DAY = 86_400_000;
const CHANNELS = 20;
const NEW_CHANNELS = 13; // the rest are channels that spiked last time
const UPLOADS = 20;
const COMMENT_CHECKS = 18; // videos whose comments are read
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

/** `known` holds shares measured earlier, by video id. Returns the field's videos and the shares to pass on. */
export async function collect(youtube, { query, searchDays, previous = [], known = {}, now }) {
  const found = await youtube.searchChannelIds({
    query,
    publishedAfter: new Date(now - searchDays * DAY).toISOString(),
  });
  const spikedBefore = previous.map((video) => video.channelId);
  const channelIds = [...new Set([...found.slice(0, NEW_CHANNELS), ...spikedBefore, ...found])].slice(0, CHANNELS);
  const playlists = await youtube.uploadPlaylists(channelIds);
  const uploads = await Promise.all(playlists.map((id) => youtube.playlistVideos(id)));
  const picked = uploads.flatMap((list) => pickUploads(list, UPLOADS, now));
  const items = await youtube.videos([...new Set(picked.map((video) => video.id))]);
  const spikes = findSpikes(items.map(toVideo).filter(Boolean), now).map((video) => ({ ...video, korean: known[video.id] }));
  const measured = await measureKorean(youtube, spikes, now);
  // Shares of dropped videos too, or the next run would measure those again instead of the ones still waiting.
  const shares = Object.fromEntries(measured.filter((video) => video.korean !== undefined).map((video) => [video.id, video.korean]));
  return { videos: keepBest(measured, now), shares };
}

/**
 * Reads comments of the best spikes: new ones first, then known ones again, since a video can spread abroad later.
 * ponytail: videos past COMMENT_CHECKS wait for a later run with their full views; raise it when the request limit allows.
 */
async function measureKorean(youtube, spikes, now) {
  const best = keepBest(spikes, now);
  const checked = [...best.filter((video) => video.korean === undefined), ...best.filter((video) => video.korean !== undefined)];
  const shares = new Map(
    await Promise.all(checked.slice(0, COMMENT_CHECKS).map(async ({ id }) => [id, koreanShare(await youtube.comments(id))])),
  );
  return spikes.map((video) => ({ ...video, korean: shares.get(video.id) ?? video.korean }));
}

/** Board with one field replaced and every field dropped that is too old or no longer in CATEGORIES. */
export function updateBoard(board, categoryId, field, now) {
  const categories = { ...board?.categories, [categoryId]: { updatedAt: new Date(now).toISOString(), ...field } };
  for (const [id, entry] of Object.entries(categories)) {
    const removed = !CATEGORIES.some((category) => category.id === id);
    if (removed || now - Date.parse(entry.updatedAt) > KEEP_SECONDS * 1000) delete categories[id];
  }
  return { categories };
}
