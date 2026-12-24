// The only file that talks to YouTube, through the official Data API v3.
// `fields` trims every response to what is used, which keeps a run inside the 10 ms of CPU on Workers Free.
import { isKoreanTitle } from './spike.js';

const API = 'https://www.googleapis.com/youtube/v3/';
const BATCH = 50; // most ids the API takes in one call

const chunk = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export function createYoutube({ key, referer, fetch = globalThis.fetch.bind(globalThis) }) {
  if (!key) throw new Error('YOUTUBE_API_KEY is not set');

  async function get(resource, params) {
    // The key goes in a header so it never shows up in a logged URL.
    // The referer is a second secret: the key is restricted to it, so a leaked key alone is refused.
    const response = await fetch(`${API}${resource}?${new URLSearchParams(params)}`, {
      headers: { 'x-goog-api-key': key, ...(referer && { referer }) },
    });
    if (response.ok) return (await response.json()).items ?? [];
    const body = await response.json().catch(() => null);
    const reason = body?.error?.errors?.[0]?.reason ?? '';
    const error = new Error(`${resource}: ${response.status} ${reason}`.trim());
    error.skippable = response.status === 404 || ['playlistItemsNotAccessible', 'commentsDisabled'].includes(reason);
    throw error;
  }

  return {
    /**
     * Channel ids behind the most viewed Korean results of 4 to 20 minutes. Without the length, Shorts
     * take most places and channels with regular videos are hardly found. Costs 1 of the 100 daily searches.
     */
    async searchChannelIds({ query, publishedAfter }) {
      const items = await get('search', {
        part: 'snippet',
        type: 'video',
        q: query,
        order: 'viewCount',
        videoDuration: 'medium',
        regionCode: 'KR',
        relevanceLanguage: 'ko',
        publishedAfter,
        maxResults: 50,
        fields: 'items(snippet(channelId,title))',
      });
      return [...new Set(items.filter((item) => isKoreanTitle(item.snippet.title)).map((item) => item.snippet.channelId))];
    },

    /** Uploads playlist id of up to 50 channels. */
    async uploadPlaylists(channelIds) {
      if (!channelIds.length) return [];
      const items = await get('channels', {
        part: 'contentDetails',
        id: channelIds.join(','),
        maxResults: 50,
        fields: 'items(contentDetails/relatedPlaylists/uploads)',
      });
      return items.map((item) => item.contentDetails.relatedPlaylists.uploads).filter(Boolean);
    },

    /** Ids and upload times of the 50 newest videos of one playlist, newest first. */
    async playlistVideos(playlistId) {
      try {
        const items = await get('playlistItems', {
          part: 'contentDetails',
          playlistId,
          maxResults: 50,
          fields: 'items(contentDetails(videoId,videoPublishedAt))',
        });
        return items.map(({ contentDetails }) => ({ id: contentDetails.videoId, publishedAt: contentDetails.videoPublishedAt }));
      } catch (error) {
        if (error.skippable) return []; // a channel with no public uploads
        throw error;
      }
    },

    /** Text of the 50 newest comments of one video. */
    async comments(videoId) {
      try {
        const items = await get('commentThreads', {
          part: 'snippet',
          videoId,
          textFormat: 'plainText',
          maxResults: 50,
          fields: 'items(snippet/topLevelComment/snippet/textDisplay)',
        });
        return items.map((item) => item.snippet.topLevelComment.snippet.textDisplay);
      } catch (error) {
        if (error.skippable) return []; // comments are off, or the video is gone
        throw error;
      }
    },

    async videos(videoIds) {
      const pages = await Promise.all(
        chunk(videoIds, BATCH).map((ids) =>
          get('videos', {
            part: 'snippet,contentDetails,statistics',
            id: ids.join(','),
            fields:
              'items(id,snippet(channelId,channelTitle,title,publishedAt,liveBroadcastContent,thumbnails/medium/url),contentDetails/duration,statistics/viewCount)',
          }),
        ),
      );
      return pages.flat();
    },
  };
}
