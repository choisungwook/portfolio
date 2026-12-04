---
type: Decision
title: File search uses its own in-memory index of the home directory
description: One background walk on the first open, kept current by a file watcher on macOS and Windows and by a 10-minute rebuild on Linux, so each keystroke is a 10 ms memory scan.
tags: [files, search, performance]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T12:00:00Z }
---

## Decision

The app keeps its own index of names under the home directory. It is built by one breadth-first walk on a background thread the first time the launcher opens. Hidden directories and known build and cache trees are skipped, and the walk stops at 12 levels and 300k entries. Search scans the index in memory.

On macOS and Windows a recursive `notify` watcher on the home directory starts with that first build, and every changed path is applied to the index in place: the old entry and everything under it are dropped, then whatever is there now is added. When the watcher reports lost events, the next open rebuilds. Linux has no watcher and rebuilds on an open when the index is older than 10 minutes.

## Reason

The request was fast search with little resource use on three platforms. Each OS has its own index (Spotlight, Windows Search, locate), each with a different API, query language and availability. Using them would mean three implementations and results that differ by OS.

The first version had no watcher. It rebuilt on an open when the index was older than 10 minutes, on the reasoning that a watcher holds thousands of watches. That holds only for inotify, which needs one watch per folder and can pass the default limit on a large home. FSEvents and ReadDirectoryChangesW watch a whole tree through one handle, so on macOS and Windows the 10-minute delay was the only thing standing between search and Everything-like freshness. Events from skipped trees (`Library`, `AppData`, `node_modules`) still wake the watcher thread, but they are rejected by a path check before the index is touched. A write to a folder that is already indexed does not re-walk it, because Windows reports every child change as a write to the parent, and re-walking a top-level folder on each save would hold the index lock for seconds.

Measured on a real home directory: 177k entries, 0.5 to 2 s to build, 8 to 12 ms per search, 0.3 ms to apply one change, and a new, renamed or deleted file is searchable about 12 ms after the change. Changes that arrive while a rebuild walks are queued under the index lock and replayed on the new index, so the rebuild window loses nothing.

The first build waits for the first open because on macOS reading Desktop, Documents and Downloads raises a privacy prompt per folder, which should not appear at a login start. Breadth first means hitting the cap drops the deepest files rather than a whole top-level folder.
