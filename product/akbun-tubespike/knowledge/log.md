# Knowledge Update Log

## 2026-12-24

* **Creation**: [Use the official API with a key, not RSS or scraping](decisions/2026-12-official-api-not-rss.md). Every way to read YouTube without a key breaks its terms, and the official API is free at this size.
* **Creation**: [The ratio needs approval from YouTube](decisions/2026-12-ratio-needs-approval.md). A metric calculated from API data is forbidden by default and allowed after accepting an amendment.
* **Creation**: [Compare with the median of recent uploads](decisions/2026-12-median-of-recent-uploads.md). The usual is a median over the same format, so no view history has to be stored.
* **Creation**: [Collect with a Worker cron into one KV key](decisions/2026-12-worker-cron-and-one-kv-key.md). Fits the free plan and keeps collected data out of git.
* **Creation**: [Keep the API key only in Cloudflare](decisions/2026-12-key-only-in-cloudflare.md). The key is typed into the dashboard as a Secret, and no local command uses it. OAuth would add secrets, not remove one.
* **Creation**: [Fields come from our own search words](decisions/2026-12-fields-from-search-words.md). YouTube categories are too broad for the topics wanted here, such as information security.
