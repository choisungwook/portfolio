---
type: Decision
title: 측정 환경은 1코어 제한, parallel query 끔, open model 부하로 고정한다
description: 호출 수와 DB·API 부하의 비례 관계를 재현 가능한 수치로 보려고 정한 측정 조건과 이유
tags: [postgresql, load-test, count]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-14T12:30:00Z }
sources:
  - id: compose
    resource: ../../compose.yaml
    title: 측정에 쓴 compose 설정
  - id: loadtest
    resource: ../../loadtest/step_load.py
    title: 단계별 부하 스크립트
---

# 측정 환경은 1코어 제한, parallel query 끔, open model 부하로 고정한다

## 결정

- `postgres`와 `api` 컨테이너에 `cpus: 1.0`을 준다.
- PostgreSQL의 `max_parallel_workers_per_gather`를 0으로 둔다.
- 부하 스크립트는 응답을 기다리지 않고 `1/rps`초 간격으로 요청을 보내는 open model로 만든다.
- 루트 `README.md` 목차에는 `(실습안함)`으로 표기한다. 측정은 작성 환경의 컨테이너에서 한 번 돌렸고, 저장소 주인이 직접 재현하기 전까지 이 표기를 유지한다.

## 이유

CPU를 제한하지 않으면 포화 지점이 호스트 코어 수에 따라 달라져 문서의 "약 51 RPS에서 포화"가 독자 장비에서 재현되지 않는다. 1코어에서 COUNT 한 번이 약 19.5ms CPU를 쓰므로 포화 지점은 `1000 / 19.5 ≈ 51` RPS로 계산할 수 있다.

parallel query를 켜 두면(기본값 2) COUNT 한 번에 leader와 worker 2개가 1코어를 나눠 써서 빨라지지 않고, 호출 수와 backend 수의 관계가 1:1이 아니게 되어 pool 크기와 DB 동시 실행 수를 함께 설명하기 어려워진다. 실서비스에서 parallel query가 COUNT 비용에 주는 영향은 이 핸즈온의 범위 밖이다.

closed model(동시 사용자 수 고정)은 응답이 느려지면 다음 요청도 늦게 보내므로 처리 한계를 넘는 순간이 latency 증가로만 드러나고 대기열이 쌓이지 않는다. 실제 사용자 트래픽은 서버 상태와 무관하게 들어오므로, 포화 뒤 pool 대기와 timeout이 쌓이는 장면을 보려면 open model이 필요하다.
