---
type: Decision
title: 재생 스케줄러는 콜백 사이를 보간한 클럭을 읽는다
description: 오디오 클럭이 콜백 크기 격자로만 움직여 프레임 표시 시각이 묶이던 문제를, 마지막 콜백 이후 경과 시간을 한 콜백 분량까지 더해 푼 결정.
tags: [makevideo, playback, audio, clock]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T02:00:00Z }
sources:
  - id: master-clock
    resource: ../../adr/2026-08-audio-is-the-master-clock.md
    title: 오디오 출력이 마스터 클럭이라는 결정
  - id: quality
    resource: ../../quality/README.md
    title: 재생 품질 계측
---

# 재생 스케줄러는 콜백 사이를 보간한 클럭을 읽는다

## 결정

* `Clock::position_samples_now()`는 `position_samples()`에 마지막 `advance` 이후 경과 시간을 더하되, 그 콜백이 넘긴 프레임 수를 넘지 않게 자른다
* 스케줄러(`clock_frame`, `until_due`, 표시 지연 계산)만 이 값을 쓰고, 끝 판정과 오디오 테스트처럼 샘플 수가 정확해야 하는 곳은 `position_samples()`를 그대로 쓴다
* `restart`와 0 프레임 콜백은 보간을 끈다

## 이유

* 오디오가 마스터 클럭인 것은 그대로다[^master-clock]. 다만 클럭은 콜백이 올 때만 512 샘플(10.67 ms)씩 움직여서, 스케줄러가 프레임 차례를 판단하는 시각도 그 격자에 묶였다. macOS 기준선에서 표시 간격 p99가 모든 프로젝트에서 33.3 + 10.7 ≈ 44 ms였던 것이 그 흔적이다
* 한 콜백 분량으로 자르면 다음 콜백이 늦어도 값이 앞질러 가지 않고, 콜백이 오면 그 자리에서 이어지므로 되돌아가지 않는다. 재생이 멈추거나 소리가 끝나 콜백이 멈추면 보간도 거기서 멈춘다
* headless 측정에서 A/V drift p99가 프로젝트 4개 중 3개에서 13~19 ms에서 9~10.5 ms로 줄었다[^quality]
* 가상 스피커로는 표시 간격 흔들림(jitter p99)이 11~15 ms에서 내려가지 않았다. 가상 스피커가 sleep으로 박자를 맞추고 늦으면 `due = now`로 다시 세기 때문에 그보다 작은 값을 판정할 수 없었다. 그래서 `present-soak --device`로 실제 출력 장치 콜백이 클럭을 움직이게 하고 다시 쟀다
* 실제 장치(MacBook Pro 내장 스피커, 48 kHz)의 연속 재생에서 jitter p99는 10.4 ms에서 2.5~3.0 ms로, 간격 p99는 43.7 ms에서 35.8~36.1 ms로 줄었다. 4K HEVC 컷 프로젝트는 jitter 10.0 ms에서 7.4 ms였다. seek와 설정 교체 시나리오는 그 사건 자체가 p99를 차지해 전후 모두 10~12 ms다
* 콜백이 `played`를 올린 직후 stamp를 쓰기 전에 읽으면 한 번 한 콜백 분량만큼 앞선 값이 나올 수 있다. 수 ns 구간이고 오차가 10.67 ms 이하라 seqlock을 두지 않았다
