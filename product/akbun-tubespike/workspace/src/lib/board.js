// What both the page and the collector need to know about the board. No DOM, no network.
const DAY = 86_400_000;

export const PERIODS = [
  { days: 1, label: '하루 이내' },
  { days: 2, label: '이틀 이내' },
  { days: 3, label: '3일 이내' },
  { days: 7, label: '7일 이내' },
  { days: 14, label: '2주 이내' },
  { days: 30, label: '한 달 이내' },
];

export const FORMATS = [
  { id: 'long', label: '일반 영상' },
  { id: 'short', label: '쇼츠' },
];

export const SORTS = [
  { id: 'ratio', label: '평소 대비 높은 순' },
  { id: 'views', label: '조회수 높은 순' },
  { id: 'recent', label: '최신순' },
];

const COMPARE = {
  ratio: (a, b) => ratioOf(b) - ratioOf(a),
  views: (a, b) => koreanViews(b) - koreanViews(a),
  recent: (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
};

/** Views estimated to come from Korea. `korean` is the share of Korean comments, missing until it is measured. */
export const koreanViews = (video) => video.views * (video.korean ?? 1);

export const ratioOf = (video) => koreanViews(video) / video.baseline;

export const isWithin = (video, days, now) => now - Date.parse(video.publishedAt) <= days * DAY;

/** Videos for one set of filters. `category` and `format` take an id or 'all'. */
export function selectVideos(board, { category, days, format, sort }, now) {
  const entries = category === 'all' ? Object.values(board.categories) : [board.categories[category]];
  // Oldest field first, so a video found in two fields keeps its newest numbers.
  const oldestFirst = entries.filter(Boolean).sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
  const unique = new Map();
  for (const entry of oldestFirst) {
    for (const video of entry.videos) {
      if ((format === 'all' || video.format === format) && isWithin(video, days, now)) unique.set(video.id, video);
    }
  }
  return [...unique.values()].sort(COMPARE[sort]);
}

/** The oldest update among the shown fields, so the page never claims to be fresher than it is. */
export function updatedAt(board, category) {
  const entries = category === 'all' ? Object.values(board.categories) : [board.categories[category]];
  const times = entries.filter(Boolean).map((entry) => Date.parse(entry.updatedAt));
  return times.length ? new Date(Math.min(...times)) : null;
}

/** Up to `size` page numbers around the current one. */
export function pageNumbers(current, total, size = 5) {
  const first = Math.max(1, Math.min(current - Math.floor(size / 2), total - size + 1));
  return Array.from({ length: Math.min(size, total) }, (_, i) => first + i);
}

export function formatViews(count) {
  const [size, unit] = count >= 1e8 ? [1e8, '억'] : count >= 1e4 ? [1e4, '만'] : [1, ''];
  const value = count / size;
  // Round down: 9,999 만 must not turn into 10,000 만, and a view count must not be overstated.
  const shown = unit && value < 100 ? Math.floor(value * 10) / 10 : Math.floor(value);
  return `${shown.toLocaleString('ko-KR')}${unit}회`;
}

export function formatRatio(ratio) {
  const shown = ratio < 10 ? Math.floor(ratio * 10) / 10 : Math.floor(ratio);
  return `${shown.toLocaleString('ko-KR')}배`;
}

export function formatAge(publishedAt, now) {
  const hours = Math.max(0, Math.floor((now - Date.parse(publishedAt)) / 3_600_000));
  return hours < 1 ? '방금 전' : hours < 24 ? `${hours}시간 전` : `${Math.floor(hours / 24)}일 전`;
}
