---
type: Decision
title: Clipboard history is polled, text only, and never written to disk
description: A thread reads the clipboard every second, skips texts password managers mark, and keeps the last 50 in memory; quitting clears them.
tags: [clipboard, privacy]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T00:00:00Z }
---

## Decision

A background thread reads the clipboard text once a second and keeps the last 50 distinct texts, each at most 20,000 characters, in memory. Texts that password managers mark as concealed or transient are skipped: the pasteboard types on macOS and the exclusion clipboard format on Windows, read directly because the clipboard plugin cannot see them. Images and files are not kept. Nothing is persisted.

## Reason

No portable change notification exists, and a one-second read of a short string is negligible. Password managers clear the clipboard after a minute, and a history that ignored their markers would keep the secret long after. The markers catch what the managers copy; a password copied by hand from anywhere else is still recorded, so keeping history only in memory limits that remaining exposure to the running process. Linux has no marker the library can read and keeps everything. Losing history on quit is the accepted cost.
