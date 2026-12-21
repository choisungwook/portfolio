---
type: Decision
title: One freeform board replaces the tabs, sidebar and inspector
description: Scenes and notes live on an endless canvas; order is a line, position is free, details open on request.
tags: [ui, storyboard]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-21T14:20:00Z }
---

## 결정

The board is the only view. A scene shows a picture, what we see and what we hear. Everything else opens in a panel on request, and production fields appear only when filled. Card position and play order are separate: a line joins scenes in order, and only a drop on that line or a new number changes it. Positions are null, meaning automatic rows, until the first card is moved by hand. The script table, the music timeline and the ideas tab were removed.

## 이유

- The earlier screen showed five tabs, two side panels and about 25 fields per scene. The person found it too much to take in and asked for a freeform board instead.
- If position decided the order, moving a card aside to compare alternatives would silently re-cut the video. A visible line keeps the order readable on any layout.
- Automatic rows mean that boards drafted by agents and older projects look tidy without anyone placing cards. Fixing every position on the first drag keeps the other cards from jumping.
- Hiding text by zoom level, not by a setting, gives an overview and a close reading in one place.
- Nothing stored was dropped. Fields without a place on the card stay in the panel and the exports. The narration script export covers reading the script in one go.
