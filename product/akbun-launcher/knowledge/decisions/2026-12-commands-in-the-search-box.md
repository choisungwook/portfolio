---
type: Decision
title: App commands live in the search results, not in a tray icon
description: App commands, clipboard history and window moves are rows the search box finds.
tags: [ui, tray, update]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T00:00:00Z }
---

## Decision

There is no tray icon, no menu and no settings window. App commands, the clipboard history entry and the window moves are rows that rank like apps. The shortcut is edited in settings.json and snippets in snippets.json.

## Reason

A launcher is reached through its search box, so that is where its own commands belong. A tray would add a second surface to test on three platforms, and on Linux it needs libappindicator at build and run time. A settings window for a single field would be more code than the feature it configures.
