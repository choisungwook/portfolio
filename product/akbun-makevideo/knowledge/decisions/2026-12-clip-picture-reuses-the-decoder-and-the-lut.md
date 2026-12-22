---
type: Decision
title: clip 반전은 decoder에서, 색 보정은 LUT 표에 구워서 적용한다
description: compositor에 새 단계를 넣지 않고 반전은 ffmpeg decode filter로, 밝기·대비·채도는 이미 sample하는 LUT 표로 처리한 결정.
tags: [compositor, color, preview-render-parity]
generated: { by: claude-code/unknown, at: 2026-12-22T00:00:00Z }
sources:
  - id: lut-module
    resource: ../../workspace/src-tauri/crates/compositor/src/lut.rs
    title: Lut::graded와 Lut::for_clip
  - id: layout-flip
    resource: ../../workspace/src-tauri/crates/render/src/layout.rs
    title: Flip과 그 ffmpeg filter
---

## 결정

- 반전은 `decoder_args`가 crop 뒤, scale 앞에 `hflip`, `vflip`을 넣어 처리함.[^layout-flip] filter graph 경로도 clip chain에 같은 filter를 넣음.
- 색 보정은 `Lut::graded`가 33점 표로 구워 clip의 LUT 자리에 넘김.[^lut-module] clip에 LUT가 있으면 LUT를 먼저 적용하고 보정을 그 위에 얹음.
- 세 slider의 정의는 `ClipPicture::grade` 하나임. gamma 부호화된 값에서 밝기는 offset, 대비는 중간 회색 기준 기울기, 채도는 luma로부터의 거리 순서로 적용함.
- 색 보정이 있는 project는 CPU 설정에서도 filter graph가 아니라 compositor로 render함.
- fallback preview는 반전만 CSS transform으로 흉내 내고 색 보정은 재생 중에 그리지 않음.

## 이유

- compositor는 GPU shader와 CPU 구현 두 벌이고, 둘의 출력이 같다는 것을 테스트로 묶어 두고 있음. shader에 보정 단계를 더하면 같은 식을 두 번 쓰게 되고 두 backend가 다르게 반올림할 자리가 생김. 이미 source마다 표 하나를 sample하고 있으므로 표를 바꾸는 쪽은 backend 코드를 건드리지 않음.
- 보정 식은 clamp 사이에서 선형이라 trilinear 보간이 정확히 재현함. 오차는 clamp를 걸치는 cell에서만 생기고 33점이면 그 cell이 범위의 1/32임.
- 뒤집힌 frame은 그냥 frame임. decode 단계에서 뒤집으면 두 backend, preview, render 어느 쪽도 반전을 알 필요가 없음.
- crop 뒤에 뒤집는 이유는 crop 값이 촬영된 파일의 가장자리를 가리키게 하려는 것임. 반대 순서면 좌우 반전을 켜는 순간 left crop이 화면의 오른쪽을 자름.
- filter graph에는 같은 보정을 넣을 단계가 없음. ffmpeg `eq`는 식이 달라 preview와 file이 어긋남. 보정이 빠진 빠른 file보다 느리더라도 편집과 같은 file을 택함.
- clip의 LUT는 지금도 filter graph 경로에서 적용되지 않음. 이번에 고치지 않았고, 색 보정과 같은 방식(compositor로 보냄)으로 맞출 수 있음.
