import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RULES, baselineOf, findSpikes, isKoreanTitle, keepBest, koreanShare, median, parseDuration, pickUploads, toVideo } from '../worker/spike.js';

const NOW = Date.parse('2026-12-24T00:00:00Z');
const video = (id, views, daysAgo, extra = {}) => ({
  id, views, title: '제목', channelId: 'c', format: 'long',
  publishedAt: new Date(NOW - daysAgo * 86_400_000).toISOString(), ...extra,
});
const usual = [900, 1000, 1000, 1100, 9_000_000].map((views, i) => video(`old${i}`, views, 40 + i));

test('median and duration', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(parseDuration('PT1H2M3S'), 3723);
  assert.equal(parseDuration('PT3M'), 180);
  assert.equal(parseDuration('P1DT1S'), 86_401);
  assert.equal(parseDuration('P0D'), 0);
  assert.equal(parseDuration(undefined), 0);
});

test('Korean hashtags alone do not make a title Korean', () => {
  assert.ok(isKoreanTitle('삿포로, 겨울과 사랑에 빠지는 8가지 순간'));
  assert.ok(isKoreanTitle('인간이 가장 잔인한 이유 #shorts #인간관계 #철학 #니체 #그라시안 #쇼펜하우어 #스토리 #인생조언 #성공 #행복 #지혜'));
  assert.ok(!isKoreanTitle('No hangul'));
  assert.ok(!isKoreanTitle('Trip #한국여행#서울여행 #한국일상'));
  assert.ok(!isKoreanTitle('#한국여행#서울여행#한국일상#한국생 활#한국음식#맛집#먹방#케이팝 #한국드라마 #K드라마 #한국브이로그# 브이로그#일상 ##좋아요 #재미있 는영상#인기영상구'));
});

test('one earlier hit does not raise the usual', () => {
  assert.equal(baselineOf(video('new', 10_000, 1), usual, NOW), 1000);
});

test('the usual leaves out the video itself, fresh uploads and the other format', () => {
  const target = video('new', 10_000, 10);
  const uploads = [...usual, target, video('fresh', 1, 1), video('short', 1, 50, { format: 'short' })];
  assert.equal(baselineOf(target, uploads, NOW), 1000);
  assert.equal(baselineOf(target, usual.slice(1), NOW), null);
});

test('only recent Korean videos over both thresholds count', () => {
  const uploads = [
    ...usual,
    video('hit', 10_000, 1),
    video('few-views', RULES.minViews - 1, 1),
    video('foreign', 10_000, 1, { title: 'No hangul' }),
    video('too-old', 10_000, 31),
  ];
  assert.deepEqual(findSpikes(uploads, NOW).map((v) => v.id), ['hit']);
  const steady = usual.map((v) => ({ ...v, views: 9_000 }));
  assert.deepEqual(findSpikes([...steady, video('usual', 9_500, 1)], NOW), []);
});

test('a channel that posts eight times a day still has a usual', () => {
  const uploads = Array.from({ length: 50 }, (_, i) => video(`v${i}`, i === 3 ? 50_000 : 1_000, i / 8));
  const picked = pickUploads(uploads, 20, NOW);
  assert.equal(picked.length, 20);
  assert.deepEqual(findSpikes(picked, NOW).map((v) => v.id), ['v3']);
  assert.deepEqual(pickUploads(usual, 20, NOW), usual);
});

test('a channel whose usual is zero is skipped rather than shown as infinite', () => {
  assert.deepEqual(findSpikes([...usual.map((v) => ({ ...v, views: 0 })), video('hit', 10_000, 1)], NOW), []);
});

test('bigger spikes from last month do not push out the ones from today', () => {
  const older = Array.from({ length: 40 }, (_, i) => video(`month${i}`, 900_000, 20, { channelId: `m${i}` }));
  const history = older.flatMap((v) => usual.map((u) => ({ ...u, id: `${v.id}-${u.id}`, channelId: v.channelId })));
  const ids = keepBest(findSpikes([...usual, ...older, ...history, video('today', 6_000, 0.5)], NOW), NOW).map((v) => v.id);
  assert.ok(ids.includes('today'));
  assert.equal(ids.length, RULES.perFilter + 1);
});

test('views from abroad do not count as a spike', () => {
  const korean = Array(48).fill('정말 좋네요 ㅎㅎ');
  assert.equal(koreanShare(korean), 1);
  assert.equal(koreanShare([]), 1, 'no comments, no correction');
  assert.ok(koreanShare(Array(49).fill('😍 so nice')) < 0.05);

  const spike = { ...video('hit', 40_000, 1), baseline: 1_000 };
  const ids = (list) => keepBest(list, NOW).map((v) => v.id);
  assert.deepEqual(ids([{ ...spike, korean: 0.02 }]), [], '800 views from Korea');
  assert.deepEqual(ids([{ ...spike, id: 'abroad', korean: 0.2 }, { ...spike, id: 'home', views: 20_000, korean: 1 }]), ['home', 'abroad']);
});

test('live streams and hidden view counts are dropped', () => {
  const item = (live, viewCount) => ({
    id: 'a', snippet: { title: 't', liveBroadcastContent: live }, contentDetails: { duration: 'PT5M' }, statistics: { viewCount },
  });
  assert.equal(toVideo(item('live', '10')), null);
  assert.equal(toVideo(item('none', undefined)), null);
  assert.equal(toVideo(item('none', '10')).views, 10);
});
