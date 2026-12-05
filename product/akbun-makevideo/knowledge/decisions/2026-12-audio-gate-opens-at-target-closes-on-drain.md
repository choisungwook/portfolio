---
type: Decision
title: 오디오 게이트는 목표 채움에서 열고 링이 비었을 때만 닫는다
description: 링 채움을 매 tick 다시 판정해 게이트가 초당 수십 번 닫히면서 재생이 끊기고 0.977배로 느려지던 문제를, 목표 채움과 빈 링 사이에 히스테리시스를 둬 푼 결정.
tags: [makevideo, playback, audio, clock]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T03:00:00Z }
sources:
  - id: interpolated-clock
    resource: /decisions/2026-12-scheduler-reads-an-interpolated-clock.md
    title: 재생 스케줄러는 콜백 사이를 보간한 클럭을 읽는다
  - id: quality
    resource: ../../quality/README.md
    title: 재생 품질 계측
---

# 오디오 게이트는 목표 채움에서 열고 링이 비었을 때만 닫는다

## 결정

* `gate_should_open = playing && !blocked && (ready || (open && !drained))`. 목표 채움(`audio_ready`)에서 열고, 열린 뒤에는 링이 완전히 비었을 때(`audio_drained`, 소리가 아직 남은 경우)만 닫는다
* 그 밖에 닫는 것은 pause, seek, 타임라인 끝, 명령 대기(blocker)처럼 이미 명시적으로 닫던 경로다
* `present-soak`의 가상 스피커도 같은 규칙을 따른다

## 이유

* feeder는 링을 목표(3072 샘플)까지 채운 뒤 5 ms 쉬고, 콜백은 그 사이 512 샘플씩 꺼낸다. 그래서 정상 재생 중에도 채움이 목표 아래로 내려가는 순간이 계속 생긴다. 매 tick 이 값을 다시 판정하면 게이트가 닫히고, 닫힌 동안은 콜백이 무음을 내고 클럭도 멈춘다
* 실제 앱에서 119초 프로젝트(컷 48개, 소스 3개, 자막, 오디오 4트랙)를 재생하며 `AKBUN_MAKEVIDEO_PLAYBACK_TRACE`로 기록했더니 재생 중 게이트가 3,909번, 합계 17.4초 닫혔다. 타임라인 118.0초가 벽시계 120.8초 걸려 0.977배였고, 50 ms를 넘는 표시 간격이 114번이었다[^quality]
* 열린 게이트를 닫지 않는 래치로 같은 프로젝트에서 닫힘 0번, 속도 1.000배, 50 ms 넘는 간격 54번이 됐다. 첫 프레임은 464 ms에서 346 ms였다
* 보간 클럭[^interpolated-clock]만 넣은 빌드는 late p50이 6.4 ms에서 1.7 ms로 줄었지만 p99와 끊김은 그대로였다. 끊김의 대부분은 클럭 격자가 아니라 이 게이트였다
* 링이 빈 뒤에도 열어 두면 클럭은 꺼낸 만큼만 가니 영상이 앞서지는 않지만, feeder가 깨어날 때마다 몇백 샘플씩 내보내 소리가 자글거린다. 빈 링에서 닫고 목표까지 채워 다시 열면 한 번의 깨끗한 멈춤이 된다. 빈 링 닫기를 더한 빌드는 실제 앱 trace를 아직 다시 재지 않았다
* 게이트가 닫힌 콜백은 `advance(0)`을 불러 보간도 멈춘다. 그러지 않으면 닫힌 동안 스케줄러가 한 콜백만큼 앞선 클럭을 읽는다
