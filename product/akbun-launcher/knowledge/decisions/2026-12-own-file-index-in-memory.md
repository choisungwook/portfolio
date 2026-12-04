---
type: Decision
title: File search uses its own in-memory index of the home directory
description: One background walk at most every 10 minutes, names only, so each keystroke is a 10 ms memory scan instead of a disk or OS index query.
tags: [files, search, performance]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T00:00:00Z }
---

## Decision

The app keeps its own index of names under the home directory, built by one breadth-first walk on a background thread the first time the launcher opens and again when it opens with an index older than 10 minutes. Hidden directories and known build and cache trees are skipped, and the walk stops at 12 levels and 300k entries. Search scans the index in memory.

## Reason

The request was fast search with little resource use on three platforms. Each OS has its own index (Spotlight, Windows Search, locate) with a different API, query language and availability, so using them would mean three implementations and results that differ by OS. A file watcher would keep the index exact but hold thousands of watches and wake on every build. A periodic walk that only runs when the launcher is used costs nothing while idle. Measured on a real home directory: 177k entries, 2 s to build, 8 to 12 ms per search, 26 MB for the whole process. The price is that a file created in the last 10 minutes may not appear yet. The first build waits for the first open because on macOS reading Desktop, Documents and Downloads raises a privacy prompt per folder, which should not appear at a login start. Breadth first means hitting the cap drops the deepest files rather than a whole top-level folder.
