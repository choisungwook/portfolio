---
type: Decision
title: Edits rewrite the shot HTML; block positions come later
description: Order, CUE, LEN, SAY and on-screen text are written back into the files an agent also edits; moving blocks is left for the next step.
tags: [editing, figure]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T10:00:00Z }
---

## 결정

The app has no project file. Every edit is a rewrite of one known spot in a shot's text: the `const CUE = [...]` line, `const LEN = n`, the `const SAY = [...]` block, or the string literal that drew a label. A label is found by its text among the inline script's string literals, and when the same text appears more than once, by the line figure.js recorded when it drew it (`FIG.trace`); if still ambiguous the app refuses and says to edit the code. Order lives in `shots.json`, never in file names. Delete moves a shot to `.trash/`.

Moving blocks by dragging is not in this version.

## 이유

- An agent and akbun edit the same files. A separate project model would drift from the HTML the agent reads, and render.sh bakes only the HTML.
- Shot numbers in an episode follow the scenes of `script.md` (s01, s03, s05, s08, s15; the gaps are scenes that are not figures). Renumbering files on reorder would break that link and the `sNN.mp4` next to them.
- Labels in the skill are plain literals passed to parts (`block(x, y, 'Client')`), so a literal search covers most of them; the traced line only settles duplicates.
- Block coordinates are expressions (`cl.r`, `1540`, `P.x - 200`, values in arrays read through variables), and one element often depends on another's return value. Rewriting them safely needs a mapping from an SVG element to the call and argument that placed it, plus a rule for derived positions. That is a larger piece than timing and text, which were what akbun needed for the 2026-12-05 recording, so it was left for the next step.
