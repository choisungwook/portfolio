# 0.1.1 learning changelog

## What was wrong

Every note got its hand from the staff it was printed on (`handOf(staff)`), and fingering stretched the hand from the thumb-side note whenever a chord was wider than five keys, with no upper limit. A score whose treble staff carries a held melody over sixteenth-note accompaniment therefore drew a right hand spanning a twelfth while the left hand hovered idle.

## What changed

The hand is now decided by reach. `splitHands` sweeps the timeline once, onset by onset, before fingering runs.

```mermaid
flowchart TD
  t[onset t] --> a[notes sounding at t, per hand]
  a --> w{span > octave?}
  w -- no --> next[next onset]
  w -- yes --> f[notes starting at t on the inner side, unfingered]
  f --> o{other hand within an octave for their whole length?}
  o -- yes --> m[move them to the other hand]
  o -- no --> k[keep; fingering leaves them without a finger]
  m --> next
  k --> next
```

Two smaller limits keep the picture honest when nothing can move:

- `suggestFingering` never takes a finger from a note the hand already holds. New notes join from the outer side while everything held stays within an octave; the rest stay unfingered.
- `Piano3D.assign` does not send a free finger to a key more than an octave from the thumb.

## Why this shape

The rule lives in `core/` next to fingering, so the 2D keyboard, the 3D hands and one-hand playback all see the same hand per note. `TimelineNote.hand` was already mutable and every consumer reads it, so no caller changed. The sweep is greedy: a note decided at one onset is never revisited, which keeps it linear in onsets and stops two hands from passing a note back and forth.

## Smaller changes in the same release

- Click to move: OSMD already knows where every note is drawn, so `ScoreView.tickAt` asks it for the nearest staff entry and returns its score tick. `msAtTick` in `core/timeline.ts` turns that tick into time on the unrolled timeline, taking the first pass through a repeat, and `TimelinePlayer.seek` jumps there without changing play or pause, so a paused click is the starting point for arrow-key stepping. A repeat range that does not hold the spot is switched off, because `play` would otherwise snap back to the range start.
- Beams: photo and MIDI imports are written as MusicXML without `<beam>` elements, so OSMD drew a flag on every 16th. Rather than compute beams in `writeMusicXml`, the score view turns on OSMD's `autoBeam` only when the file has no `<beam>`, which leaves publisher beams alone.
- Finger numbers: the toggle hides only the numbers. The 3D hands still read the fingers to place themselves, so the marks keep their fingers and `Piano3D` gets a separate `setNumbersVisible`.
- Pedal: the timeline now keeps `pedalUps`, the times the score lifts the pedal (a MusicXML pedal "change" is a lift and a press at once). `soundEndMs` lets a note ring to the next lift; a score without marks lifts at each barline, the way most accompaniment is pedaled. The player only stretches note lengths, so no sustain state lives in the synth.
- Sound: the grand piano stays the Salamander sampler (CC-BY 3.0). The digital piano is a Tone.js FM synth built in code, so it needs no sample files and carries no license of its own. `setVoice` releases the sounding notes before switching.
- Print: the on-screen score is laid out for the window width, which on a wide screen is a different line break than paper. `ScoreView.print` loads the same MusicXML into a second OSMD with `pageFormat: 'A4_P'` in an off-screen container, and print CSS hides everything else. At zoom 1 OSMD puts one bar of 16ths per A4 line; zoom 0.6 gives three to four, like a printed score.
- Note step: `nextOnset` in `core/timeline.ts` finds the next or previous distinct start time among the selected hands' notes, so a chord or both hands striking together is one step. `TimelinePlayer.stepNote` seeks there and sounds only those notes; the existing position listener already moves the cursor and repaints the hands.
- Fixed bars per line: OSMD breaks lines by its width in its own units, pixel width divided by zoom. `ScoreView` turns off OSMD's `autoResize` and, on load and on every resize, sets the zoom to container width / 1320, so that unit width never changes and neither do the line breaks. 1320 px at zoom 1 equals an A4 page at the print zoom 0.6, so screen and paper break the same way.
- Fingering on the score: `parseMusicXml` takes an optional visitor that sees each pitched note with its staff, tick and MIDI pitch, so `addFingering` reuses the parser's tick arithmetic instead of walking the MusicXML a second time. The renderer keys the timeline's fingers by staff, tick and pitch and writes `<fingering placement="above|below">` by hand; OSMD then draws them. A printed fingering in the file is left as it is. Toggling reloads the score, since OSMD has no switch to hide fingerings.
- Fingering by cost: the old fingering filled fingers greedily, five fingers on neighboring white keys from wherever the hand was, so a turning figure ran out of fingers and repeated the thumb. `fingerGroups` now searches every fingering of each onset and keeps the cheapest path through the whole hand (Viterbi). A step costs by how far each finger pair is from its comfortable span (`COMFORT`, in semitones); the same finger on two different keys in a row costs as much as an impractical stretch, but only within one written voice (`TimelineNote.line`), because moving from the bass to an inner voice is a lift, not legato. Held keys are part of the search state, so a melody note held over a running voice gets the finger that leaves the voice room. With the pedal on, `splitHands` lets a hand release a bass note struck earlier, since the pedal holds its sound, and the app works the fingering out again when the pedal is switched.
- Repeated figures: the Viterbi search breaks ties by whatever came before, so two copies of one figure could get different fingers. `unifyPatterns` cuts each hand into half-measure cells, keys a cell by its notes' offsets, pitches and lengths, and gives every copy the fingering most copies use. A copy keeps its own fingers when the new ones would put a finger on a key still held or on the key just before or after in its line. The release time a pedal let-go sets is stored on the note (`releaseMs`), so the renderer stops showing the key as pressed from that moment; the pedal keeps it sounding, but the hand is elsewhere.
- Waterfall: `drawWaterfall` in `renderer/keyboard.ts` shares the 2D keyboard's key columns (`layout`), so a bar lands exactly on its key. It is redrawn on every player position update, which the player already sends once per animation frame, so no second render loop is needed. The bar ends at the release time when the hand lets go early, matching what the keyboard shows. The look (black stage, glow, sparks) is drawn without any particle state: each spark's place comes from a hash of the note and the time since it started, so a paused or stepped view draws the same picture.
- End of the piece: the player used to call `pause()` at the end, which releases every sounding note, and set the position to 0. Ties were merged correctly, but the final notes end on the barline, so they were cut at the moment they should start to decay. The player now stops its frame loop without releasing the synth and keeps the position at the end; `play()` already starts over from 0 when the position is at the end.
- Jump after the bass: a figure the left hand took over still began each bar in the right hand, because its first note sounds with the bass and one hand cannot strike both. With the pedal on, `jumpAfterBass` delays that note by a third of its length (a 32nd for a 16th) and gives it to the left hand, and the bass counts as released at that moment. It only applies when the note sits under a right-hand melody note, the bass is at least four times as long as the note, and either the next note of its line is already in the left hand or the note is more than an octave under the melody, where the right hand cannot take it at all (a run under a final chord). The function runs before the reach split as well as after it: before, it catches the unreachable first note, and once that note's jump releases the bass, the reach split moves the rest of the run to the left hand on its own. The delay also shows in playback, which is how the passage sounds when played this way. The bass stays on the beat, so seeking to a measure start still plays it.
- Same hand for the same figure: in an introduction the right hand is free, so the reach split left the treble figure in the right hand, and the left hand only took it over once the melody arrived. `followLeftCopies` compares half-measure cells by note offset, pitch and length. When another cell's left hand holds all of this cell's left-hand notes plus some of its right-hand notes, those right-hand notes move to the left hand, using the copy that explains the most of them. A cell whose left hand plays fewer than two notes is skipped, so a right-hand line over left-hand rests never moves on a chance match.
- Idle hands: `Piano3D` always drew both hands, and a hand with no keys parks at its last anchor, which in a left-hand-only introduction is right where the left hand plays. The renderer now tells `Piano3D.setActiveHands` which hands have a note sounding or starting within 1.5 seconds of now; the margin keeps a hand from blinking off over a short rest.
- Focus after a toolbar click: a clicked button keeps focus, and the Space handler skipped focused buttons so Space would not press them twice, which left Space dead after any toolbar click. Now a document-level `click` listener blurs the button or checkbox that was used (looking up from the icon's SVG, the usual click target), and a `change` listener blurs a menu once a value is chosen; the click that opens a menu is left alone. Space then counts as a playback key everywhere except fields the user types into (`typing()`).
