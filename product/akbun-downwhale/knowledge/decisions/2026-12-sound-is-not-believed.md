---
type: Decision
title: Sound is woken after every absence, whatever the browser says of it
description: Safari on phones can report running sound that nobody hears, so it is switched off and on again, and replaced if that fails.
tags: [audio, safari, mobile]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T09:00:00Z }
sources:
  - id: silent
    resource: https://bugs.webkit.org/show_bug.cgi?id=276687
    title: WebAudio goes silent when closing another tab that had audio
  - id: foreground
    resource: https://bugs.webkit.org/show_bug.cgi?id=263627
    title: AudioContext is not consistently resumed when page is brought to foreground
  - id: focus
    resource: https://bugs.webkit.org/show_bug.cgi?id=276016
    title: Web Audio sounds stop playing after losing focus of Safari
---

## 결정

When the page is seen again, `Sound.back()` suspends and resumes the context without asking for its state, and the first touch does it once more. If the clock of the context stands still a second later, the next touch closes it and makes a new one. Turning all sound on with the button always makes a new one.

## 이유

- On an iPhone the sound was gone after another app had been in front. The page only resumed a context that did not say `running`. Reports say that Safari may call a silent context running[^silent], leave it `interrupted`[^foreground], or need a suspend before the resume[^focus].
- A promise of `resume()` may never settle, so nothing waits for it and a timer resumes a second time.
- What is resumed later may not count as part of the touch, so in a touch it is resumed at once as well. One tap comes as `pointerup` and `touchend`, and both are used.
- A context that is silent while its clock runs cannot be told from a good one. Who hears nothing presses the sound button, so that is where a new beginning is certain.
- The long buffers are kept, so a new context takes about 20 ms and not a visible pause in the ride.

`test/sound.test.js` plays these faults with a make-believe context. They were not seen on a device here: there is no iPhone and no simulator on this machine.
