---
type: Decision
title: Clipboard history is polled, text only, and never written to disk
description: A thread reads the clipboard every second and keeps the last 50 texts in memory; quitting clears them.
tags: [clipboard, privacy]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T00:00:00Z }
---

## Decision

A background thread reads the clipboard text once a second and keeps the last 50 distinct texts, each at most 20,000 characters, in memory. Images and files are not kept. Nothing is persisted.

## Reason

No portable change notification exists, and a one-second read of a short string is negligible. People copy passwords and tokens, and a launcher cannot reliably tell those apart, so keeping history only in memory limits the exposure to the running process. Losing history on quit is the accepted cost.
