# 0.1.1

## Added

- Click a note or measure in the score to move there: playback goes on from that spot, and a paused score stays paused.
- While paused, the left and right arrow keys step one note back or forward, so the hand shape can be studied chord by chord.
- Sustain pedal on/off: with the pedal on, notes ring until the score's pedal lift, or until each barline when the score has no pedal marks.
- Sound choice: grand piano (sampled) or digital piano (synthesized in the app).
- The number of bars on a line no longer changes with the window size; a bigger window draws the score bigger.
- Print the score on A4 pages from the printer icon in the toolbar.
- After clicking a toolbar button or choosing from a menu, Space plays and pauses right away: the control no longer keeps the keyboard focus.
- The 3D piano hides a hand that has nothing to play around the current moment, so in a passage for one hand the other hand no longer sits on the same keys.
- Waterfall view: notes fall onto the keyboard, each bar as long as the note is held, with its finger number.
- Finger numbers on the score: right-hand numbers above the notes, left-hand numbers below, the same fingering the hands show. The key icon in the toolbar switches them off on the score, keyboard and 3D piano together; the hands keep moving.

## Fixed

- At the end of the piece playback stops on the last measure and lets the final chord and tied notes ring out, instead of cutting them and jumping back to the first measure. Play starts again from the top.
- Suggested fingering plays connected lines the way a pianist would: no finger plays two different keys in a row of one line, scales take the standard 1-2-3-1-2-3-4-5 with the thumb passing under, and an open fifth in the left hand is 5 and 1. With the pedal on, the left hand lets go of a struck bass note and takes the inner figure above it, so far fewer notes are left without a finger.
- With the pedal on, when the left hand plays a figure in the treble staff over a bass it strikes, it now takes the figure's first note too, just after the bass, instead of handing that one note to the right hand. The right hand plays only the melody, and the notes that neither hand could reach before, including the run under the final chord, now have fingers.
- A figure that the left hand plays with its bass once the melody comes in is also the left hand's before the melody, so an introduction is played the same way as the bars that repeat it, with no switch of hands when the melody enters.
- A figure that comes back in the same notes and rhythm is fingered the same way each time.
- A bass key held only by the pedal is no longer shown as pressed once the hand lets go of it, so the 3D left hand no longer stretches a finger back to it.
- Eighth and 16th notes are beamed by beat, as printed music is, instead of each carrying its own flag. Scores whose MusicXML already has beams keep them.
- Virtual hands no longer stretch past an octave. When a melody and its accompaniment share one staff and the other hand is free, the accompaniment notes the hand cannot reach go to the other hand, in color, finger numbers, the 3D hands and one-hand practice.
- A note that neither hand can reach lights up without a finger number instead of pulling a finger across the keyboard.
