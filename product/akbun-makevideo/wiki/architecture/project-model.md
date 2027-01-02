# The project model

One JSON object, written to a `.akbunvideo` file and read back by both sides.

```text
project
  version                                  the storage format, 4 today
  settings { width, height, rate }         the canvas, and the timebase
    rate   { num, den }                    frames per second, 30000/1001 for 29.97
  assets[] { id, path, name, kind,         kind is video | audio | image
             durationMs, width, height, hasAudio }
  tracks[] { id, kind, name, muted, hidden, locked,
             clips[] { id, assetId, start, in, out, volume, opacity,
                       speed, preservePitch, fadeIn, fadeOut, gain,
                       picture { flipH, flipV, brightness, contrast, saturation },
                       volumeKeyframes, blendMode },
             visualItems[] { id, start, duration, zIndex,
               transform { x, y, width, height, rotation, opacity },
               animation { x, y, width, height, rotation, opacity },
               blendMode,
               content { kind, ... } } }
```

- `start`, `in` and `out` are frame indexes on `settings.rate`. `start` is the position on the timeline; `in`/`out` are the source span. A clip's timeline length is `(out - in) / speed`, rounded to the nearest frame.
- Keyframes use absolute project frames. The left keyframe owns the easing to the next one; `hold` switches exactly on the right keyframe.
- `durationMs` on an asset is the one time left in milliseconds. It is what ffprobe measured about a file rather than a position on the timeline, and it becomes frames the moment a clip is made from it.
- An asset's `id` is a hash of its path, so importing the same file twice updates one row instead of adding a second, and a project reopened next week still points its clips at the same assets.
- Video tracks composite in array order: track 1 is the bottom layer. The timeline draws them reversed so V1 sits at the bottom of the screen, which is where every other editor puts it.
- Visual items belong to video tracks. Their coordinates and size are project pixels, not Program Monitor pixels. Items on one track draw by ascending `zIndex`, then `id`; track array order remains the primary layer order.
- `content.kind` is `text`, `shape`, `image`, `videoOverlay` or `adjustment`. An adjustment item applies its LUT to the layers already painted below it.
- Clip and visual-item `blendMode` is `normal`, `multiply` or `screen`.
- Text and shape content share `fills[]`, `stroke` and `shadow`. Fills paint bottom to top and each paint is solid, linear gradient, radial gradient, image or video.
- Rectangle, rounded rectangle, ellipse, line, polygon and star use the same transform and visual style. Rounded rectangle alone reads `cornerRadius`; line alone reads its arrow flags.
- A new Text, Shape or picture-in-picture takes a clip-free video track that is free for its whole time with nothing above it, or makes one. At the eight-video-track limit it uses the top video track instead. Track creation and item creation are one undo step.
- Selection borders, transform handles and guides are editor state and never appear in `visualItems`.
- `hidden` on a video track removes it from the preview, the render **and** the timeline length. `muted` silences a track but keeps its picture.
- `gain` is a fixed multiplier on a clip's sound, set by loudness levelling and capped at 24 dB. It is separate from `volume`, which stays the 0..1 fader. `picture` mirrors the clip and corrects its colour, each value -1..1 with 0 meaning as shot. Both are left out of the file while they are at their defaults, so a project nobody levelled or corrected reads the same as before.
- A transition with both clip IDs is a dissolve that ends at their cut. An empty `fromClipId` is a fade in over the start of `toClipId`, an empty `toClipId` a fade out over the end of `fromClipId`. `Document::apply` settles transitions after every command, in `command/transitions.rs`.
- `locked` changes nothing about what plays or renders. It makes the document refuse any command that would alter the track's clips, visual items, subtitle style or transitions; see [the timeline model](./timeline.md).

## Versions

Version 1 stored every time in whole milliseconds (`startMs`, `inMs`, `outMs`) and `settings.fps` as a single integer. Version 2 introduced frame counts and visual items. Version 3 introduced paint stacks and shared stroke and shadow objects. Version 4 adds animation, playback speed, audio fades, volume curves, blend modes and adjustment layers.

Older files still open. `crates/edit/src/migrate.rs` converts timeline fields as they are read, and supplies version 4 defaults for missing fields. The visual-content deserializer converts legacy paint fields into the current style. Saving writes version 4 fields only.

A version 1 file whose `fps` says `29.97` opens on 30000/1001, because that is what the number meant. Believing the decimal is how the approximation gets back in.

## Changing the rate

Changing the rate in Project Settings rescales every clip to the nearest frame of the new one, so a cut stays where it was in time rather than keeping its frame number. Between rates that divide — 30 and 60 — it is exact and reversible. Between 23.976 and 24 it is not, and a clip can move by up to half a frame, which is as close as the new rate can hold.

## One implementation

Rust defines this shape, in `crates/edit`, and the page reads it. There is no second definition to keep in step any more — the page never constructs a project, it draws one. Every clip field added later still needs a `#[serde(default)]`, or an older project file stops opening.

## What is guaranteed about a clip

A clip that comes out of the model has a length, has a non-negative in point, does not reach past the end of its source, and does not overlap its neighbours. Those are checked after every command; the reasoning and the one exception — opening a file repairs rather than refuses — are in [the timeline model](./timeline.md).
