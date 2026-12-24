---
type: Decision
title: Count only the views estimated to come from Korea
description: Views are multiplied by the share of Korean comments, so a video that spread in a populous country does not look like a hit in Korea.
tags: [youtube, metric]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T09:10:00Z }
---

## Decision

Views from Korea are estimated as the total views times the share of Korean comments among the 50 newest. The spike, the 5,000 view minimum and the sort by views use this estimate. Emoji-only comments count as not Korean, and one Korean comment is added to every sample. A video without comments keeps its full views, and none drops to zero. The shares of dropped videos are kept in the board too, so the next run measures the videos still waiting instead.

## Reason

- One video of a Korean channel can spread in a populous country and pass the usual many times over without being popular in Korea.
- YouTube shows views by country only to the owner. The country in a channel's profile describes the channel, not who watched the video.
- Seen on four videos by hand: two popular in Korea had only Korean comments (48 of 48, 60 of 60). Two with 640,000 to 740,000 views from hashtag channels had 2 and 7 comments, none in Korean.
- The requests come out of the same limit of 50 a run, so a run reads 20 channels instead of 30.
- Few comments already count: two foreign comments and no Korean one leave a third of the views. A small Korean video whose first comment is only an emoji can drop out until more comments arrive.
- The usual is not corrected, since that would need the comments of every upload. A channel always watched from abroad is therefore marked down more than it should be.
