// Decides what counts as a spike. Pure functions: change the rules here and nowhere else.
import { FORMATS, PERIODS, isWithin, koreanViews, ratioOf } from '../src/lib/board.js';

export const RULES = {
  minRatio: 2, // at least twice the channel's usual views
  minViews: 5_000, // below this, a tiny channel's 40 → 400 would look like a hit
  minSamples: 5, // earlier uploads needed before "usual" means anything
  settleDays: 3, // uploads younger than this are still gaining views, so they do not set the usual
  shortSeconds: 180, // the API has no Shorts flag; Shorts can run up to 3 minutes
  perFilter: 12, // videos kept for each period and format
};

/**
 * Whether a title is written in Korean. Channels abroad fill titles with Korean hashtags to reach more viewers,
 * so Hangul counts only outside hashtags. A tag cut by a space leaves a scrap, hence the share.
 */
export function isKoreanTitle(title) {
  const count = (text) => text.match(/[가-힣]/g)?.length ?? 0;
  const written = count(title.replace(/#\s*[^\s#]*/g, ' '));
  return written >= 2 && written * 10 >= count(title);
}

/**
 * Share of comments written in Korean, from 0 to 1. It stands in for the share of views from Korea, which YouTube
 * shows only to the owner. Emoji-only comments count as not Korean: videos that spread abroad get mostly those.
 * The added 1 leaves a video without comments at its full views and never lowers one to zero.
 */
export function koreanShare(comments) {
  const korean = comments.filter((text) => /[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(text)).length;
  return (korean + 1) / (comments.length + 1);
}

export function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function parseDuration(iso) {
  const [, days, hours, minutes, seconds] = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '') ?? [];
  return (days ?? 0) * 86_400 + (hours ?? 0) * 3_600 + (minutes ?? 0) * 60 + Number(seconds ?? 0);
}

/** API item to the flat shape that is stored and drawn, or null when it cannot be compared. */
export function toVideo(item) {
  const seconds = parseDuration(item.contentDetails?.duration);
  const views = Number(item.statistics?.viewCount); // NaN when the owner hides it
  if (!seconds || !Number.isFinite(views) || item.snippet.liveBroadcastContent !== 'none') return null;
  return {
    id: item.id,
    title: item.snippet.title,
    channel: item.snippet.channelTitle,
    channelId: item.snippet.channelId,
    publishedAt: item.snippet.publishedAt,
    thumbnail: item.snippet.thumbnails?.medium?.url ?? '',
    format: seconds <= RULES.shortSeconds ? 'short' : 'long',
    views,
  };
}

/**
 * Which uploads of one channel to look up. Fresh ones take at most half the places: a channel that posts
 * many times a day would otherwise have nothing older left to set its usual.
 */
export function pickUploads(uploads, count, now) {
  const isFresh = (video) => isWithin(video, RULES.settleDays, now);
  const fresh = uploads.filter(isFresh).slice(0, count / 2);
  return [...fresh, ...uploads.filter((video) => !isFresh(video)).slice(0, count - fresh.length)];
}

/** Median views of the channel's other uploads in the same format, or null when there are too few. */
export function baselineOf(video, uploads, now) {
  const views = uploads
    .filter((other) => other.id !== video.id && other.format === video.format && !isWithin(other, RULES.settleDays, now))
    .map((other) => other.views);
  return views.length >= RULES.minSamples ? median(views) : null;
}

const isSpike = (video) => koreanViews(video) >= RULES.minViews && ratioOf(video) >= RULES.minRatio;

/** Spiking videos among every channel's uploads, by total views. */
export function findSpikes(videos, now) {
  const longest = Math.max(...PERIODS.map((period) => period.days));
  const byChannel = Map.groupBy(videos, (video) => video.channelId);
  return videos
    .filter((video) => video.views >= RULES.minViews && isWithin(video, longest, now) && isKoreanTitle(video.title))
    .map((video) => ({ ...video, baseline: baselineOf(video, byChannel.get(video.channelId), now) }))
    .filter((video) => video.baseline > 0 && isSpike(video));
}

/** The best few for each filter, by views from Korea where they are known. */
export function keepBest(videos, now) {
  const spikes = videos.filter(isSpike).sort((a, b) => ratioOf(b) - ratioOf(a));

  // A day-old video rarely beats a month-old one, so each period keeps its own top list.
  const kept = new Set();
  for (const { days } of PERIODS) {
    for (const { id: format } of FORMATS) {
      const matching = spikes.filter((video) => video.format === format && isWithin(video, days, now));
      for (const video of matching.slice(0, RULES.perFilter)) kept.add(video);
    }
  }
  return spikes.filter((video) => kept.has(video));
}
