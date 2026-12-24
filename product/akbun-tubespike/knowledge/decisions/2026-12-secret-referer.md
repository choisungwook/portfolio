---
type: Decision
title: Restrict the key to a secret referer
description: The key only works together with a made-up address that is stored as a second Cloudflare Secret.
tags: [security, cloudflare, youtube]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T07:00:50Z }
sources:
  - id: restrictions
    resource: https://docs.cloud.google.com/api-keys/docs/add-restrictions-api-keys
    title: Adding restrictions to API keys
---

## Decision

The Worker sends `YOUTUBE_REFERER` as the `referer` header, and the key is limited to that address with the Websites restriction. The address is random, has no DNS record and is written in no file. Without the Secret no header is sent, so the code can be deployed before the restriction is turned on.

## Reason

- Google restricts server keys by IP address[^restrictions], but a Worker has no fixed one. A proxy with a fixed address would be a server to run.
- The real domain as referer would stop nobody, because it is public and any client can send the header.
- A secret address makes a key copied by mistake useless by itself. A small slip is enough to leak one, such as typing it as the name of a Secret, because names are visible.
- It does not help when both Secrets leak together. The API restriction and the lowered daily quota limit the damage then.

[^restrictions]: Adding restrictions to API keys
