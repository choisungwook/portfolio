# 0.2.3 learning changelog

## Fewer controls on the practice screen

The practice screen had about thirty controls, and most were set once and never touched while playing. This version removes the ones that only add reading load. The camera bar kept nine buttons and a live angle readout, but rotation and zoom were already on the canvas, so the bar now keeps the two views worth switching to. The camera modes behind the removed buttons stay in `PianoCamera` because tests exercise them.

The dynamics mode is still read by the player from the `#dynamics` select, so moving the element into the Settings form needed no change to the player or its listener. The `≈p` label, which redrew on every frame, and the duplicate 3D Sustain button were deleted together with their drawing code.

Two toggles shared a look with other controls. The piano panel toggle drew the same `keys` icon as the 2D keyboard mode, and the finger numbers icon was another key. A new `panel` icon and a circled 1, the badge drawn on the keys, separate them. The tempo slowdown from 0.2.1 stays, but `paintKeyboard` now compares the player's current rate with the slider and marks the label while it is lower, since a reason kept in a tooltip reads as a wrong tempo.

Where each control now lives:

```mermaid
flowchart LR
  T[practice toolbar] --> P[pedal icon]
  S[Settings] --> D[dynamics select]
  C[3D camera bar] --> K[Keys]
  C --> F[Full body]
  V[canvas] --> R[drag, wheel, double-click]
```

## Update from Settings

The update flow already lived in main as `runUpdateCheck`, called from the app menu. Settings reaches it through one new IPC channel, `update:check`, so the dialogs, the macOS dmg swap and the Windows electron-updater path are shared and not written twice. `settings:get` now also returns `app.getVersion()` for the version line.
