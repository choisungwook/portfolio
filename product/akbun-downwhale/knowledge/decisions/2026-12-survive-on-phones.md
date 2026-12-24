---
type: Decision
title: A page that failed on a phone never fails the same way twice
description: Loading makes little garbage, a lost picture is rebuilt in place, and the next page after a failure starts lighter.
tags: [webgl, memory, safari, mobile]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-23T18:30:00Z }
---

## 결정

- Meshes are written straight into typed arrays, and distance fields are measured without making arrays.
- A lost WebGL context is rebuilt in the same page one quality level lower. `main.js` must not reload the page.
- `Guard` marks a page in front. A mark that is still there at the next start means the browser ended the last page, and the new one starts a level lower for a week. When the lightest level failed too, the page waits for a tap, so that Safari cannot load it round and round.

## 이유

iPhone Safari ends a page that takes too much memory and loads it again. If the page does the same thing again, Safari gives up with "A problem repeatedly occurred". Reloading on a lost context has the same effect, so both cases have to come back lighter.

Loading was the dangerous moment, not riding. In WebKit on a Mac at 390 by 844, web content and GPU process together peaked at 727 MB while loading. Most of that was lists of small arrays in the mesh builder and in `skin()`. Without them, and with the phone level, the peak is 453 MB, and riding takes about 330 MB instead of 386 MB. These numbers are not from an iPhone.

Going to the background removes the mark, because iOS ends background pages for reasons of its own. For the same reason a context lost out of sight lowers nothing.

Power saving on an iPhone shows 30 frames a second whatever the page draws. `Pace` therefore gives the sharpness back when three cuts did not change a steady thirty.
