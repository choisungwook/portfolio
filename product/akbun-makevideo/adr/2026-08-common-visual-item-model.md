# Common visual item model

## Decision

- Keep every element drawn over a clip as one `VisualItem`; distinguish text, shape, image and video overlay in `content`
- Store position and size in project pixels, rotation in degrees and opacity in the shared transform
- Store start and duration as frame counts on the project rate
- Place items on video tracks and order them by track position first, then item `zIndex`
- Keep selection outlines, handles and guides outside the project model
- Give text and shapes one shared style: bottom-to-top paint fills, optional stroke and optional shadow
- Store media paints by asset id and keep solid and gradient paints self-contained
- Animate each shared transform property with project-frame keyframes and outgoing easing
- Give clips and visual items Normal, Multiply and Screen blend modes
- Represent an adjustment layer as a timed visual item whose LUT affects only content already painted below it

## Reason

- Program Monitor and export can consume one stored shape without converting display coordinates
- Selection and Inspector can edit one transform regardless of content kind
- Frame-based time follows the same exact timebase as clips
- Editor-only decorations cannot leak into an exported frame
- A shared style keeps Inspector, migration and rasterization from implementing the same visual properties twice
- Per-property tracks keep static transform values as backward-compatible fallbacks
- A timed visual item gives adjustment layers the same ordering, selection and undo rules as every other overlay

## Tradeoffs

- Content-specific properties arrive with each content feature rather than expanding the common transform
- Items may overlap in time, so ordering must stay explicit and deterministic. Which track a new item lands on is [a later decision](../knowledge/decisions/2027-01-overlapping-layers-take-their-own-track.md)
- A video paint cannot use the static filter-graph overlay optimization and takes the per-frame composited route
