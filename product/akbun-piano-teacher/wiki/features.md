# Feature map

What a user can see and act on, by the name this wiki uses for it. Selectors are from `workspace/src/renderer/index.html`; the lists inside them are rendered by `workspace/src/renderer/app.ts`.

| Name | Selector | What it does |
|---|---|---|
| Nav | `#nav`, `[data-view]` | Switches between Library, Practice, Review (only for photo-recognized songs, `#nav-review`) and Settings |
| Notice | `#notice` | Status and error line in the header; click to clear |
| Task | `#task` | Progress of a running OMR import, with Cancel (`#task-cancel`) |
| Import button | `#import` | Opens the file dialog for MusicXML, MIDI or page images |
| Song list | `#song-list` | Songs by title; click to practice |
| Play button | `#play` | Large round button with a play or pause icon (also Space); orange while playing. Toolbar buttons, checkboxes and menus drop keyboard focus once used, so Space plays and the arrows step notes from anywhere except a text or number field |
| Note step | ← / → keys | While paused: back or forward to the previous or next time a note starts (a chord is one step) in the selected hands, sounding those notes; cursor, keyboard and hands follow |
| Position | `#song-title`, `#position` | Song and current measure |
| Tempo | `#tempo` | Playback and target tempo, 0.25× to 1.5× |
| Repeat | `#loop-on`, `#loop-from`, `#loop-to` | Repeat icon, filled while on: plays the measure range over and over |
| Hands | `#hand-r`, `#hand-l` | Which hands sound and light up |
| Pedal | `#pedal` | Pedal icon, filled while on: notes ring until the score's pedal lift, or until the next barline when the score marks no pedal. Off plays each note for its written length. Switching it works the fingering out again, since with the pedal a hand may let go of a struck bass note |
| Sound | `#voice` | Grand piano (sampled, Salamander Grand Piano, CC-BY 3.0) or digital piano (synthesized in the app, no samples). Remembered per machine |
| Metronome | `#metronome` | Metronome icon, filled while on: click on every beat, accented downbeat |
| Piano panel | `#keys-toggle` | Keyboard icon, filled while on: hides the 2D keyboard or 3D piano so the score gets the whole height |
| MIDI input | `#midi-device` | Labeled "MIDI": the USB-MIDI device whose keys light up; "No MIDI input" when none is connected, "Not available" when Web MIDI is denied |
| Score | `#score` | OSMD rendering, full width, every line starting at the same left edge (no part name); the same bars stay on each line at any window size (a wider window draws them bigger), and they break where the printout does; the cursor follows the note that started last. Eighths and shorter are beamed by beat when the file has no beams of its own. A click on a note or measure moves there (first pass through repeats); playing goes on from that spot, paused stays paused, and switches off a repeat range that does not hold it |
| Review | `#view-review`, `#omr-list` | One tile per recognized measure: status color on the left edge, notation text, Apply. A separate view so the score fills Practice |
| Finger numbers | `#fingers-toggle` | Key icon with a 1 in the toolbar, filled while on, shown with or without the piano panel: shows or hides finger numbers on the score (right hand above the note, left hand below; the same fingering the hands use), the 2D keyboard and the 3D piano; the hands still move. Remembered per machine |
| Print | `#print` | Printer icon: lays the score out again on portrait A4 pages (three to four bars a line, no cursor) and opens the print dialog, where "Save as PDF" also works |
| Hands toggle | `#hands-toggle` | Hand icon, shown in 3D: filled while the hands show; a click hides or shows them |
| View mode | `#view-mode` | 2D keyboard, 3D piano or waterfall under the score; remembered per machine |
| Waterfall | `#waterfall` | Notes fall onto the 2D keyboard on a black stage from the next 2.5 seconds of score time: pill-shaped bars as long as the note is held, outlined in white and glowing in the hand's color, with the finger number at the bottom when the bar is tall enough. A glowing line marks the top of the keys, and a sounding key throws a glow and rising sparks. Follows the hand checkboxes and the finger toggle |
| Keyboard | `#keyboard` | 2D: 88 keys, right hand blue, left hand green, a finger number on every sounding key a hand can reach (printed or suggested; staff is not hand, see `splitHands`), your keys outlined in orange |
| 3D piano | `#piano3d` | 3D: one piano from above; sounding keys sink, light by hand and show the finger number at their front edge; virtual hands with jointed fingers strike each key within an octave of the thumb and lift before the note ends; your keys light orange. A hand with no note within 1.5 seconds of now (or whose checkbox is off) is hidden, so an idle hand never covers the keys the other hand plays |
| Settings | `#settings-form` | Vision provider, Codex path and model, Claude model and API key, library location |

Icon toggles keep their state in `aria-pressed` and remember it per machine in localStorage (`toggle#<id>`).

## Planned, not built

From the intent document's phases, in order:

| Phase | Item |
|---|---|
| P0 | Run `omr-eval` on the target pieces and record go/no-go; vector PDF coordinates; MediaRecorder seek |
| P1-b | PDF input, staff-system cropping and barline detection, double reading, original measure image next to the rendering, note-level editing |
| P3, P4 | Recording a take (removed in 0.1.0 on request), camera video, the report and compare view. `core/analysis.ts` still judges a take but nothing calls it |
| P5 | LLM explanation of a report and follow-up questions |
| P6 | Wait mode and the four guide levels |
| P7 | Fingering suggestions, hand tracking, side camera, pedal correction |
