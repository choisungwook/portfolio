# 0.2.3 learning changelog

## Fewer controls on the practice screen

The practice screen had about thirty controls, and most were set once and never touched while playing. This version removes the ones that only add reading load. The camera bar kept nine buttons and a live angle readout, but rotation and zoom were already on the canvas, so the bar now keeps the two views worth switching to. The camera modes behind the removed buttons stay in `PianoCamera` because tests exercise them.

The dynamics mode is still read by the player from the `#dynamics` select, so moving the element into the Settings form needed no change to the player or its listener. The `≈p` label, which redrew on every frame, and the duplicate 3D Sustain button were deleted together with their drawing code.

Where each control now lives:

```mermaid
flowchart LR
  T[practice toolbar] --> P[pedal icon]
  S[Settings] --> D[dynamics select]
  C[3D camera bar] --> K[Keys]
  C --> F[Full body]
  V[canvas] --> R[drag, wheel, double-click]
```
