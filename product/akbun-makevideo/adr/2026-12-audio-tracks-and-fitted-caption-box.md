# Voice-over cuts get eight audio tracks, a fitted caption box, drawn still items and AI track mute

## Decision

Audio tracks have their own limit of eight (`MAX_AUDIO_TRACKS`). Video and subtitle tracks keep the limit of four.

A text style may carry `background: {color, paddingX, paddingY, radius}`. The compositor draws one box per laid-out line, from the first to the last inked glyph plus the padding, behind the glyphs. The alpha byte of `#rrggbbaa` is the box opacity. Adjacent lines share an edge instead of overlapping. The text is inset by the padding so the first line's box is not cut at the item edge. The page canvas preview draws the same box from `measureText`.

`setTrackFlags` (mute and hide) is on the AI editing allow list. Track removal stays off it.

An `image` visual item is placed like a video overlay: the same placement, the same `-loop 1` still input a still clip uses, its transform taken at the item start. Before this it was accepted by the model and drawn by nothing.

A font family that matches no family name is looked up as a PostScript name, so `Pretendard-ExtraBold` picks that weight.

The timeline gets the edit controls an editor reaches for: Shift with the wheel sets track height (Option with the wheel scrolls sideways, which Shift did before), Cmd+T and a toolbar button add a dissolve at the cut nearest the playhead, and its length is an app setting (`defaultTransitionSeconds`, 0.5 s). Captions on the timeline are shaded blocks, and the subtitle inspector edits the caption box. Opening a project file keeps the subtitle track style; the reader used to drop it. `+ Subtitle` and Option+S add a caption at the playhead (creating the subtitle track if needed), cut short at the next caption so captions never overlap, and a double-click on a caption block edits its words in place. `setTrackFlags` also renames a track (1 to 40 characters), from a double-click on the track name or its context menu, which also deletes the track. A lane's context menu closes all of its gaps in one undo step, Shift with the up or down arrow moves to the previous or next marker, and the media panel searches by name, marks media nothing uses and removes it in one step.

## Reason

A narrated list video, such as the Steam deal episodes built from `episode.json`, keeps voice, music, effects, transition sounds and the source sound apart, muted until a person checks it for Content ID. That is five audio tracks. The four-track limit was set for video decoders and for header room; audio tracks decode no picture and the track list scrolls.

A full-width caption band leaves an empty dark strip under a short sentence and covers the game picture. A box that follows the words is what the episode style asks for, and only the compositor knows how wide the rendered line is, so the box has to be drawn there rather than baked into an image.

Graphics baked to transparent PNG, such as an information panel, are stills over the picture; an image item that renders nothing made them impossible without a second video clip track per panel. A text style has no weight field, and adding one would touch the inspector, the canvas preview and the file format; the PostScript name reaches the weight with none of that.

Muting a track is reversible and keeps the clips, so it carries no more risk than the gain changes AI editing already makes.

## Consequences

Projects written with `background` still open in older builds, which ignore the field. Transition kinds other than dissolve are still missing; a converter maps Push, Blur Dissolve and Zoom In to dissolve. Overlay placements, video and still alike, still read their transform once at the item start, so keyframed motion on them does not reach the render.
