# Feature map

What a user can see and act on, by the name this wiki uses for it. Selectors are from `workspace/src/renderer/index.html`; the lists inside them are rendered by `workspace/src/renderer/app.ts`.

| Name | Selector | What it does |
|---|---|---|
| Nav | `#nav`, `[data-view]` | Switches between Library, Practice, Review (only for photo-recognized songs, `#nav-review`) and Settings |
| Notice | `#notice` | Status and error line in the header; click to clear |
| Task | `#task` | Progress of a running OMR import, with Cancel (`#task-cancel`) |
| Import button | `#import` | Opens the file dialog for MusicXML, MIDI or page images |
| Sample study | `#empty-library`, `#example` | When the library is empty, open an eight-measure exercise without saving anything to disk. |
| Song list | `#song-list` | Songs by title; click to practice |
| Play button | `#play` | Play or pause with Space or the round button. The button turns orange during playback. Keyboard navigation keeps controls focusable with Tab. |
| Note step | `#previous`, `#next`, ← / → keys | While paused: back or forward to the previous or next time a note starts (a chord is one step) in the selected hands, sounding those notes; cursor, keyboard and hands follow |
| Position | `#song-title`, `#position` | Song, current measure and last measure |
| Tempo | `#tempo`, `#tempo-label` | Choose 0.25× to 1.5×. The label shows the current speed. With 3D hands visible, a fast leap may slow playback briefly; the label then turns bold blue and reads `· leap`. Hide the hands for a fixed tempo. |
| Repeat | `#loop-on`, `#loop-from`, `#loop-to` | Repeat icon, filled while on: plays the measure range over and over. Starts off on every launch and is not remembered, since the range resets to measures 1–8 for each song |
| Hands | `#hand-r`, `#hand-l` | Mint for the left hand and blue for the right. Changes update the keys and falling notes even while paused. |
| Pedal | `#pedal` | The toolbar icon is the only switch. The right heel stays planted and the toe follows the pedal in 3D. When enabled, notes ring until the score's pedal lift, or until the next barline when the score marks no pedal. Off plays each note for its written length. Switching it works the fingering out again, since with the pedal a hand may let go of a struck bass note |
| Dynamics | `#dynamics` | In Settings, not the practice toolbar, since it is set once. Auto dynamics uses stored velocities and marks first. For unmarked notes it estimates the attack from meter, staff, pitch and duration. Score only keeps unmarked notes even. Even touch ignores all velocity changes. Remembered per machine |
| Sound | `#voice` | Grand piano (sampled, Salamander Grand Piano, CC-BY 3.0) or digital piano (synthesized in the app, no samples). Remembered per machine |
| Metronome | `#metronome` | Metronome icon, filled while on: click on every beat, accented downbeat |
| Piano panel | `#keys-toggle` | Panel icon (a window with its bottom strip, unlike the 2D keyboard icon), filled while on: hides the keyboard, 3D piano or waterfall so the score gets the whole height |
| MIDI input | `#midi-device` | Labeled "MIDI": the USB-MIDI device whose keys light up; "No MIDI input" when none is connected, "Not available" when Web MIDI is denied |
| Score | `#score` | OSMD rendering, full width, every line starting at the same left edge (no part name); the same bars stay on each line at any window size (a wider window draws them bigger), and they break where the printout does; the cursor follows the note that started last. Eighths and shorter are beamed by beat when the file has no beams of its own. A click on a note or measure moves there (first pass through repeats); playing goes on from that spot, paused stays paused, and switches off a repeat range that does not hold it |
| Review | `#view-review`, `#omr-list` | One tile per recognized measure: status color on the left edge, notation text, Apply. A separate view so the score fills Practice |
| Finger numbers | `#fingers-toggle` | Circled 1 icon in the toolbar, the badge the keys wear, filled while on, shown with or without the piano panel: shows or hides finger numbers on the score (right hand above the note, left hand below; the same fingering the hands use), the 2D keyboard and the 3D piano; the hands still move. Remembered per machine |
| Print | `#print` | Printer icon: lays the score out again on portrait A4 pages (three to four bars a line, no cursor) and opens the print dialog, where "Save as PDF" also works |
| Hands toggle | `#hands-toggle` | The hand icon in 3D shows or hides the mannequin and hands together. |
| View mode | `#view-mode [data-mode]` | Switch directly between 2D keyboard, 3D piano and Waterfall. The app remembers the choice. |
| Fit song | `#fit-toggle` | Zoom in on the range of the whole piece or show all 88 keys. The 3D camera leaves space for the hands. |
| Waterfall | `#waterfall` | Bars show the next 2.5 seconds of score time over beat lines and shaded black-key lanes. Each bar reaches the keys on its onset and ends at release. The strike glows and sparks unless reduced motion is on, in which case only the glow remains. |
| Keyboard | `#keyboard` | 2D: 88 keys, right hand blue, left hand mint, a finger number on every sounding key a hand can reach (printed or suggested; staff is not hand, see `splitHands`), your keys outlined in orange |
| Camera | `#piano3d canvas`, `[data-camera]` | Two buttons. Keys is first and the view 3D opens on: only the hands over the keys, no arms or body. Full body shows the seated mannequin. Hold the left mouse button over the hands or piano and drag horizontally to orbit 360° or vertically to change elevation. The arrow keys also rotate the focused view. The wheel zooms. Home on the canvas or a double-click returns to the keyboard and resets zoom without moving playback. |
| 3D piano | `#piano3d` | A seated player follows the music with the torso, arms and wrists. The hands lift for leaps and brake before landing. The keys pivot, light by hand and show finger numbers. Virtual hands with jointed fingers cup over nearby keys, open for octaves and lift ahead of repeated strikes; your keys light orange. An idle or muted hand draws back in Full body and Arms and disappears in the keyboard close-up. |
| Settings | `#settings-form` | Vision provider, dynamics, Codex path and model, Claude model and API key, library location |
| Update | `#set-version`, `#check-update` | In Settings: the installed version and Check for updates, which opens the same dialogs as the app menu item. Disabled while a check runs |

Icon toggles keep their state in `aria-pressed` and remember it per machine in localStorage (`toggle#<id>`), except Repeat.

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
