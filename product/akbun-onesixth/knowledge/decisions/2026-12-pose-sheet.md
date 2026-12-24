---
type: Decision
title: The traveller moves by a sheet of poses in numbers
description: Rows of numbers are mixed by the moment, and a page draws all of them side by side.
tags: [character, animation]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T07:23:48Z }
---

## 결정

`js/poses.js` holds a row of numbers for each pose, and `testkit/sheet.html` draws every moment with the renderer of the game. Poses are judged on that sheet, not in play.

## 이유

- Before, each state had formulas of its own. On leaving the Moon both forearms came together in front of the chest and the legs stood side by side, which looked like someone in prayer. Nobody saw it in the code, and in play it passed in seconds.
- Where nothing is stood on, a stiff body looks like a doll. Knees and elbows rest half bent, hands stay apart, and the limbs follow the trunk late.
- The numbers cost nothing to download and hold from every side, which drawn frames would not.
