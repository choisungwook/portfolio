# Architecture

One Cloudflare Worker does two jobs: a cron collects videos into KV, and `/api/board` hands them to a static Astro page through the edge cache. A page view never calls YouTube. The page filters in the browser, so changing a filter sends no request.

## Data flow

```mermaid
flowchart LR
  cron[Cron, every 30 minutes] --> collect[worker/collect.js]
  collect --> youtube[YouTube Data API v3]
  collect --> spike[worker/spike.js]
  spike --> kv[(KV: board)]
  kv --> api[/api/board, edge cache 5 minutes/]
  api --> page[Browser: filter, sort, draw]
```

## Modules

| File | Responsibility | Change it to |
|---|---|---|
| `src/lib/categories.js` | Fields and their search words | Add, rename or remove a field |
| `src/lib/board.js` | Periods, formats, sorting, number formats. Shared by page and Worker | Add a period or a sort |
| `worker/spike.js` | `RULES` and what counts as a spike | Tune the thresholds |
| `worker/youtube.js` | The only calls to YouTube | Change the data source |
| `worker/collect.js` | One run: which field, which channels, merging the result | Change the schedule or the request budget |
| `worker/index.js` | Worker entry: `/api/board` and the cron | Add an endpoint |
| `public/_headers` | Security headers of the static files | Allow another image or script source |
| `src/pages/`, `src/scripts/main.js`, `src/styles/` | The page | Change what people see |

A test fails when a source file passes 1,000 lines.

## One run

`planRun` derives the field, the search words and the search window from the clock, so there is no progress to store. With 15 fields, each field refreshes every 7.5 hours.

1. Search the field's words for the most viewed Korean videos of 4 to 20 minutes. Only the channel ids of results with a Korean title are used.
2. Take 13 of those channels, then the channels that spiked in the last run, up to 20.
3. List each channel's 50 newest uploads and read the view counts of 20: at most 10 from the last 3 days, the rest older, so a channel that posts all day still has a usual.
4. Compare each video with the median of the channel's other uploads in the same format, leaving out uploads younger than 3 days. Keep videos with a Korean title, not counting hashtags, at most 12 per period and format.
5. Read the 50 newest comments of up to 18 of these videos, new ones first. The share of Korean comments times the views is the estimate of views from Korea. Drop videos that no longer spike with it. The shares are stored, those of dropped videos included, so the next run reads the videos still waiting. Comments are not stored.
6. Replace this field in the board and drop fields older than 7 days.

A run makes at most 48 requests and 2 KV calls; Workers Free allows 50. A failed run writes nothing, so the page keeps the previous data.

## Stored data

KV holds one key, `board`, which expires 7 days after the last write:

```json
{
  "categories": {
    "economy": {
      "updatedAt": "2026-12-24T00:00:00.000Z",
      "videos": [
        {
          "id": "video id",
          "title": "title",
          "channel": "channel name",
          "channelId": "channel id",
          "publishedAt": "2026-12-23T00:00:00Z",
          "thumbnail": "https://i.ytimg.com/...",
          "format": "long",
          "views": 58000,
          "baseline": 3800,
          "korean": 0.98
        }
      ],
      "shares": { "video id": 0.98, "id of a dropped video": 0.02 }
    }
  }
}
```
