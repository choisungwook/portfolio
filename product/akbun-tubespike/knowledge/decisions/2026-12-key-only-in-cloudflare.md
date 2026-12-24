---
type: Decision
title: Keep the API key only in Cloudflare
description: The key is typed into the dashboard as a Secret, and no local command uses it. OAuth would add secrets, not remove one.
tags: [security, cloudflare, youtube]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T04:30:00Z }
sources:
  - id: secrets
    resource: https://developers.cloudflare.com/workers/configuration/secrets/
    title: Cloudflare Workers secrets
  - id: oauth
    resource: https://developers.google.com/youtube/registering_an_application
    title: YouTube Data API authorization credentials
---

## Decision

The key is entered in the Cloudflare dashboard with the type Secret. There is no script that fills the store with real data, and local work uses made-up videos.

## Reason

- The repository is public. A key file that git ignores is one wrong command away from being published, so there is no key file.
- A Cloudflare Secret cannot be read back after it is saved[^secrets].
- OAuth is for reading a person's private YouTube data[^oauth]. It needs a client secret and a refresh token, both more powerful than a key that only reads public data. The YouTube Data API does not accept service accounts for this use.
- The cost is that the first full collection takes about 7 hours, and search words can only be judged on the deployed site.

[^secrets]: Cloudflare Workers secrets
[^oauth]: YouTube Data API authorization credentials
