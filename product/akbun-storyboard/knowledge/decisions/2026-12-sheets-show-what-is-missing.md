---
type: Decision
title: Sheets are a separate page, and an undrawn picture is a row
description: Reference sheets for characters, props, places and effects live outside the board, make missing pictures explicit, and stay safe from older versions.
tags: [sheets, ui, data-model, compatibility]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-22T00:00:00Z }
sources:
  - id: sheet-course
    resource: https://youtu.be/uL57WgZbToQ
    title: Course on making AI character sheets, the origin of the sheet rules in SKILL.md
---

## 결정

Sheets have their own page, reached from a bar along the bottom edge. A sheet is made of cells, and a cell exists before its picture does. Scenes and sheets are joined by a link table that is changed with add and remove operations. `scene_brief` returns what is needed to draw one scene. The app never generates pictures. The rules for making a sheet are in the agent playbook[^sheet-course], not in the app.

`cells.media_id` is a plain foreign key without `ON DELETE`, unlike every other image reference. A backup is marked `akbun-storyboard/3` only when it contains a sheet.

## 이유

- An image model invents what it has not been shown, so the empty cells are the most useful part of a sheet. Rows make them visible to the person and to agents in the same way.
- The board is for reading scenes in order. Reference pictures between them would bring back the clutter that the [freeform board](2026-12-freeform-board.md) removed.
- A person and an agent edit at the same time. Writing a whole list of sheets on a scene would drop the other's change.
- Older binaries stay installed and share the data folder. They count sheet pictures as unused, and only the database can stop them. The delete now fails and the pictures stay. Do not "fix" this to `SET NULL`.
- Projects without sheets still open in older versions, which refuse the others instead of dropping sheets silently.
