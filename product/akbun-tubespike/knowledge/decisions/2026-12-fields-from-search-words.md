---
type: Decision
title: Fields come from our own search words
description: YouTube categories are too broad for the topics wanted here, such as information security.
tags: [youtube, fields]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T05:00:00Z }
---

## Decision

Each field is a list of search words in `categories.js`. A search finds channels, and every recent spike of those channels goes into the field. YouTube categories and video tags are not used.

## Reason

- YouTube has a short fixed list of categories, such as Science & Technology and Education. Information security and economy have none of their own.
- Uploaders pick the category and tags themselves, often by leaving the default.
- The cost is that a channel's off-topic video lands in the field. This matters most for narrow fields like information security, where a general news channel can match. If real data shows it, check the video's own title and tags against the field's words.
