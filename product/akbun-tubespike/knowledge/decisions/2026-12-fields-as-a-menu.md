---
type: Decision
title: Fields are a menu, not one more filter row
description: A wall of buttons with the same weight was hard to read, so the field is chosen first and three filters stay above the list.
tags: [ui]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T07:09:12Z }
---

## Decision

The fields are a side menu, like the departments of a shop, and a closed menu on a narrow screen. Above the list stay the format, the period and the sort. The page starts with all fields, all formats and 7 days.

## Reason

- 23 buttons were visible at once and nothing said where to start.
- Period and sort are changed rarely, so a closed select is enough. Its options show how many videos each period has, so nobody has to try them to find an empty one.
- The format stays visible because Shorts and regular videos are looked for on purpose.
