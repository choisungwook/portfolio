# Decisions

Why the project is the way it is.

## List

* [Archive the Cloudflare version](2026-12-archived.md) - Collection kept going over the free CPU limit, so scheduled collection fits a Claude scheduled task better.
* [Use the official API with a key, not RSS or scraping](2026-12-official-api-not-rss.md) - Every way to read YouTube without a key breaks its terms, and the official API is free at this size.
* [The ratio needs approval from YouTube](2026-12-ratio-needs-approval.md) - A metric calculated from API data is forbidden by default and allowed after accepting an amendment.
* [Compare with the median of recent uploads](2026-12-median-of-recent-uploads.md) - The usual is a median over the same format, so no view history has to be stored.
* [Collect with a Worker cron into one KV key](2026-12-worker-cron-and-one-kv-key.md) - Fits the free plan and keeps collected data out of git.
* [Keep the API key only in Cloudflare](2026-12-key-only-in-cloudflare.md) - The key is typed into the dashboard as a Secret, and no local command uses it. OAuth would add secrets, not remove one.
* [Search only for regular videos](2026-12-search-regular-videos.md) - A search without a length finds mostly channels that live on Shorts, so regular videos were rare.
* [Limit channels by country, not views by comment language](2026-12-channel-country.md) - Channels from South Korea, the United States, Japan and Europe only. Reading comments cost CPU time over the free limit.
* [Look at the first ten channels of each search](2026-12-top-ten-channels.md) - Fewer channels cost less CPU time. The channel itself is needed to know what is usual.
* [Korean must stand outside the hashtags](2026-12-korean-outside-hashtags.md) - Channels abroad put Korean hashtags on their Shorts, so Hangul inside hashtags does not make a title Korean.
* [Fields are a menu, not one more filter row](2026-12-fields-as-a-menu.md) - A wall of buttons with the same weight was hard to read, so the field is chosen first and three filters stay above the list.
* [Restrict the key to a secret referer](2026-12-secret-referer.md) - The key only works together with a made-up address that is stored as a second Cloudflare Secret.
* [Fields come from our own search words](2026-12-fields-from-search-words.md) - YouTube categories are too broad for the topics wanted here, such as information security.
