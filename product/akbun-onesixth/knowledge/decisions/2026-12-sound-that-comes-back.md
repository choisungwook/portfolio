---
type: Decision
title: What Safari says about sound is not believed after another app
description: The sound is stopped, started and if need be made anew, because a phone may leave it dead without an error.
tags: [audio, safari, iphone]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T08:17:50Z }
sources:
  - id: silent
    resource: https://bugs.webkit.org/show_bug.cgi?id=263627
    title: WebKit bug 263627
  - id: stuck
    resource: https://bugs.webkit.org/show_bug.cgi?id=276687
    title: WebKit bug 276687
---

## 결정

After every return to a phone the sound is stopped and started, and once more at the next touch. A computer, which does not lose it, only starts it. When its clock stands, the next touch closes it and opens a new one. After a return the sound button opens a new one too.

## 이유

- An `AudioContext` that was left for another app may say `running` and stay silent,[^silent] stay `interrupted`, or never answer `resume()`.[^stuck] The page used to wake it only when it did not say `running`.
- A promise that never settles must not be waited for, so the second try goes by a timer.
- A phone allows only a few contexts, so the old one is closed.
- Silence while the clock runs cannot be seen by a page. A visitor who hears nothing presses the sound button, so that is the way out.
