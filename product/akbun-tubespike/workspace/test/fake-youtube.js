// A stand-in for the Data API: same endpoints and shapes, made-up channels. Used by the tests and `npm run demo`.
const HOUR = 3_600_000;
const AGES = [5, 20, 40, 65, 130, 200, 300, 400, 500, 600, 650, 700, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500]; // hours

const hash = (text) => [...text].reduce((sum, char) => (sum * 31 + char.codePointAt(0)) >>> 0, 7);

const picture = (seed) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="hsl(${seed % 360} 35% 45%)"/><text x="160" y="98" fill="#fff" font-size="22" font-family="sans-serif" text-anchor="middle">샘플 썸네일</text></svg>`,
  )}`;

function video(id, now) {
  const [channelId, index] = [id.slice(0, id.lastIndexOf('-')), Number(id.slice(id.lastIndexOf('-') + 1))];
  const seed = hash(id);
  const usual = 3_000 + (hash(channelId) % 60_000);
  const spike = index < 8 && seed % 3 === 0 ? 2 + (seed % 40) : 0.7 + (seed % 60) / 100;
  return {
    id,
    snippet: {
      channelId,
      channelTitle: `샘플 채널 ${hash(channelId) % 100}`,
      title: `샘플 영상 ${index + 1}: 제목이 두 줄을 넘어가도 카드 높이가 흔들리지 않는지 확인하는 ${seed % 1000}번 문장`,
      publishedAt: new Date(now - AGES[index] * HOUR).toISOString(),
      liveBroadcastContent: 'none',
      thumbnails: { medium: { url: picture(seed) } },
    },
    contentDetails: { duration: hash(channelId) % 4 === 0 ? 'PT45S' : 'PT12M30S' },
    statistics: { viewCount: String(Math.round(usual * spike)) },
  };
}

/** `calls` collects every request, so a test can count them. */
export const fakeFetch = (now, calls = []) => async (input) => {
  const url = new URL(input);
  calls.push(url);
  const params = url.searchParams;
  const ids = (params.get('id') ?? '').split(',');
  const items = {
    search: () => Array.from({ length: 50 }, (_, i) => ({ snippet: { channelId: `UC${hash(params.get('q'))}x${i}`, title: '샘플 영상' } })),
    channels: () => ids.map((id) => ({ contentDetails: { relatedPlaylists: { uploads: id.replace('UC', 'UU') } } })),
    playlistItems: () =>
      Array.from({ length: AGES.length }, (_, i) => ({
        contentDetails: {
          videoId: `${params.get('playlistId').replace('UU', 'UC')}-${i}`,
          videoPublishedAt: new Date(now - AGES[i] * HOUR).toISOString(),
        },
      })),
    videos: () => ids.map((id) => video(id, now)),
    // One video in five spread abroad.
    commentThreads: () =>
      Array.from({ length: 50 }, (_, i) => ({
        snippet: { topLevelComment: { snippet: { textDisplay: hash(params.get('videoId')) % 5 || i < 10 ? '좋아요' : '😍😍' } } },
      })),
  }[url.pathname.split('/').pop()]();
  return Response.json({ items });
};
