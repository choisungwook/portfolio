---
type: Decision
title: 라우드니스 평준화는 한 번 측정한 고정 gain으로 적용한다
description: clip의 source 구간을 ebur128로 한 번 측정해 곱할 값 하나를 저장하고, 레벨을 따라가는 filter를 쓰지 않은 결정.
tags: [audio, loudness, preview-render-parity]
generated: { by: claude-code/unknown, at: 2026-12-22T00:00:00Z }
sources:
  - id: loudness-module
    resource: ../../workspace/src-tauri/crates/render/src/loudness.rs
    title: 측정 인자, 요약 parser, gain 계산과 테스트
  - id: amix-test
    resource: ../../workspace/src-tauri/crates/audio/tests/amix.rs
    title: 재생 mixer와 ffmpeg mix를 gain 3으로 비교하는 테스트
---

## 결정

- 평준화는 clip의 source 구간을 ffmpeg `ebur128`로 한 번 측정하고, 그 결과로 계산한 배수 하나를 `clip.gain`에 저장함.[^loudness-module]
- 배수는 -16 LUFS에 닿는 양과 true peak를 -1 dBTP에 맞추는 양 중 작은 쪽이고, 24 dB를 넘지 않음. 측정값이 -70 LUFS 이하면 무음으로 보고 거부함.
- 측정은 clip의 잡음 제거 뒤, 속도 변경 앞에서 함.
- `clip.gain`은 0..1 fader인 `clip.volume`과 별개의 필드임. 재생 mixer와 render의 volume 식 모두 fader와 fade를 곱한 뒤 gain을 곱함.[^amix-test]
- 측정은 app command가 하고, 적용은 page가 보내는 `setClipLoudness` 편집임. undo 한 번으로 되돌아감.

## 이유

- `loudnorm`이나 `dynaudnorm`처럼 레벨을 따라가는 filter는 상태를 가짐. 재생은 playhead 위치에서 clip의 decoder를 시작하므로, 같은 1초가 재생을 시작한 위치에 따라 다른 크기로 나오고 항상 clip 첫 프레임에서 시작하는 render와도 달라짐. 이 앱은 preview와 render가 같은 소리를 내는 것을 다른 무엇보다 앞에 둠.
- 곱셈 하나는 상태가 없어 어디서 시작하든 같은 sample에 같은 값을 곱함.
- `volume`의 상한을 올려 평준화 값을 거기에 넣는 방법은 버림. `volume`은 model, render 식, fallback preview가 모두 1로 자르고 있고, 사용자가 움직이는 fader와 측정으로 정해진 값이 한 숫자에 섞이면 평준화를 끄는 것이 "원래 volume으로 돌아가는 것"이 될 수 없음.
- 목표를 YouTube 기준 -14가 아니라 -16 LUFS로 둔 이유는 streaming 쪽이 큰 것은 줄이고 작은 것은 그대로 두기 때문임. 조금 작게 올리면 손해가 없고, peak 여유가 남음.
- 고정 gain이라 한 clip 안에서 큰 구간과 작은 구간의 차이는 그대로 남음. 그 차이를 줄이려면 clip을 나눠 각각 평준화하면 됨.
- trim을 크게 바꾸거나 잡음 제거 강도를 바꾼 뒤에는 측정값이 낡음. 자동으로 다시 측정하지 않은 이유는 slider를 움직일 때마다 ffmpeg가 clip 전체를 읽게 되기 때문임. checkbox를 껐다 켜면 다시 측정함.
