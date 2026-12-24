---
type: Decision
title: A recorded voice speaks a few lines and no more
description: The narration is recorded ahead with a speech model, sparse, and never needed to play.
tags: [narration, audio, tts]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T06:34:34Z }
sources:
  - id: model
    resource: https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-8bit
    title: Qwen3-TTS 1.7B VoiceDesign, 8 bit, Apache 2.0
---

## 결정

Eleven English lines are recorded once with Qwen3-TTS VoiceDesign[^model] and deployed as small MP3 files. Each is spoken at most once in a journey, with at least 4 seconds of silence after it.

## 이유

- The page is about being alone. A voice that goes on would be company, so a line that misses its moment is dropped, not queued.
- Speech made in the visitor's browser depends on the voices of the device, and a model on a server would end the free static hosting. A recording sounds the same everywhere and costs 390 KB.
- VoiceDesign takes the voice and the mood as words, which gave the whispers and pauses that the lines need. It makes the voice anew each time, so the description never changes, and of three readings per line the one nearest in pitch and timbre was kept.
- MP3 plays in every browser with WebGL2, AAC does not in all builds of Chromium and Firefox.
- The words show in place of the hint, because two texts at once pull the eye apart. Only the hints for leaving and for the edge of space come first.
