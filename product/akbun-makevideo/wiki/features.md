# Editor controls

| Area | Selector | Action |
|---|---|---|
| Pages | `#page-tabs`, `#page-project` | Switch between Edit and Deliver. The bar also shows the open project |
| Theme, settings | `#page-theme`, `#page-settings` | Switch dark and light, open App settings |
| Media Pool: bins | `#bin-list`, `#btn-new-bin` | Click filters the files, right-click renames or deletes, drop a file to move it |
| Media Pool: timelines | `#timeline-list`, `#btn-new-timeline` | Click opens a timeline, right-click renames, duplicates or deletes it. New offers the same, wide, vertical or square size |
| Media Pool: files | `#pool-files`, `#asset-search`, `#btn-import`, `#btn-remove-unused` | Files of the open bin. Import puts new files in that bin |
| Program monitor zoom | `#monitor-zoom-out`, `#monitor-zoom-label`, `#monitor-zoom-in` | Zoom out, return to Fit, zoom in |
| Pane sizes | `.split`, `workspace-layout.js` | Drag the gutter between two panes, double-click to reset. Sizes and track height stay in the browser storage of this app |
| Guides | `#source-guides`, `#program-guides`, `guides.js` | Safe areas, subtitle area, thirds and centre lines on both monitors. Rust draws them on the native picture (`present/src/surface.rs`) |
| Timecode, track height | `#timeline-time`, `#track-height` | Playhead and timeline length, height of every track |
| Timeline tools | `#timeline-toolbar` | Icons with their names on hover |
| Transition | `.timeline-transition`, `.transition-handle`, `add-transition` | A dissolve where clips touch, a fade at a free edge. The handle drags the length |
| Snapping | `#btn-magnet`, `#menu-snap`, `toggle-snap` (N) | Switches the magnet, also during a drag |
| New layer | `[data-add-layer]`, `.lane.new-track.top` | Click adds an empty video track on top. Dropping text, a shape, media or a clip on the row makes the track and puts it there |
| Tracks and subtitles menu | `#btn-tracks` | Add a video, audio or subtitle track, import or export SRT |
| Other outputs | `#deliver-more`, `#deliver-timeline`, `#deliver-srt` | Open timeline as FCPXML plus one SRT per subtitle track, the first subtitle track as SRT, or a video file to YouTube |
| Clip source | `#clip-slip-back`, `#clip-slip-forward`, clip context menu | Slip by one frame, or replace the source with the file selected in the Media Pool |
| Render settings | `#deliver-settings`, `#rs-range`, `#rs-summary`, `#rs-add` | Name, folder, range, size and quality of the next job |
| Render queue | `#deliver-queue`, `#queue-list`, `#queue-start`, `#queue-cancel` | Jobs with progress, missing fonts and the YouTube upload of a finished whole render |
| Fonts | `#text-font`, `#text-font-face`, `#subtitle-font`, `#subtitle-font-face` | Family and weight. A font this machine lacks reads "Not installed" |
