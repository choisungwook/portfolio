---
type: Decision
title: Scene-relative keyframes
description: Keep timed camera, image, caption and sound cues with their scene when editors rearrange the board.
tags: [timing, storage, interop]
generated: { by: codex/gpt-6, at: "$(date -u +%FT%TZ)" }
---

## Decision

Each keyframe has an editable id and a unique second within its parent scene, including the end point. A camera move can therefore land exactly on a cut. The focus uses normalized coordinates, so framing is independent of preview resolution. Keep free-form beats alongside keyframes.

## Consequences

- Reordering scenes changes the project clock but preserves local cues. Reject a trim that would lose a cue. The operator can move it first.
- Project backups with keyframes use version 2 so older readers reject them instead of silently discarding timed edits. Version 1 remains readable. A restore assigns fresh scene and media references inside one transaction.
- A keyframe image must belong to the scene's project. Count it as in use until the last reference disappears. Back up before switching versions and keep older binaries away from a data folder containing keyframes.
- Keep the existing storyboard skill JSON contract for presentations. Use the project ZIP to transfer a timed board.
