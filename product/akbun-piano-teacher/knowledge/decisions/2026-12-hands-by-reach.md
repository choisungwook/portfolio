---
type: Decision
title: Hands by reach, not by staff
description: Notes one hand cannot hold within an octave move to the other hand when it is free; notes still out of reach light without a finger.
tags: [fingering, 3d, hands]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-12T12:00:00Z }
---

## 결정

`splitHands` in `core/fingering.ts` runs before fingering. At every onset, when the notes one hand holds span more than an octave (`REACH`, 7 white-key steps), the notes starting there on the inner side (the low ones of the right hand, the high ones of the left) go to the other hand if that hand stays within an octave for as long as they sound. Held notes and printed fingering never move. Notes that still cannot be reached keep their hand but get no finger, and the 3D hand does not stretch a finger to a key more than an octave from its thumb.

## 이유

- In 0.1.0 the staff fixed the hand. A score with a held melody around G5 over C4 sixteenths in the treble staff made the 3D right hand show thumb on C4 and little finger on G5, a twelfth no hand reaches. A beginner copying that picture learns something unplayable.
- Players read a melody over an inner accompaniment in one staff as "the free hand takes the inner voice". When the left hand only strikes short notes on the beat, the greedy check at each onset is enough to find that.
- An octave is the beginner limit; a wider stretch is possible for large hands but not something to show as the default.
- The inner side moves because the outer side is usually the melody (top of the right hand) or the bass (bottom of the left).
- When the other hand is busy (a whole note held in the bass), nothing can move without the pedal, and the key lights without a finger. With the pedal on, players release a bass note they struck earlier and let the pedal hold it, so the rule lets the hand go then; notes struck at the same moment still cannot be released.
- Fingering is chosen by cost over the whole line, not greedily note by note: a greedy fill runs out of fingers on a turning figure and repeats the thumb, which breaks legato. The same finger twice in a row on different keys is allowed only between different written voices, where the hand lifts anyway.
- When a figure the left hand took over starts with the bass under a right-hand melody note, the left hand plays the bass on the beat and jumps to the figure's first note a 32nd late, instead of the right hand taking that one note. A learner reads "right hand melody, left hand everything else" more easily than a figure that switches hands on every bar, and the pedal already holds the bass. The bass stays on the beat rather than moving early, so seeking to a measure start still plays it.
- A figure the left hand plays with its bass later is played by the left hand from its first appearance, even where the right hand is free. A learner who meets the figure in the right hand in the introduction has to relearn it in the left hand when the melody enters, and the switch is what confuses.
- A repeated figure takes one fingering, the one most of its copies get. A learner memorizes a pattern's fingering once; two copies fingered differently read as a mistake even when both are playable.
- Moving notes to the other hand also changes "one hand at a time" practice: the moved notes sound with the hand that now plays them.
