---
type: Topic
title: 호출당 비용이 큰 쿼리는 처리 한계를 계산해 두고, 넘은 뒤에는 pool을 늘려도 풀리지 않는다
description: COUNT 실측으로 얻은 처리 한계 계산법과 포화 뒤 pool·timeout 조정이 증상만 옮기는 이유
tags: [postgresql, connection-pool, capacity]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-14T12:40:00Z }
sources:
  - id: count-csv
    resource: ../../results/count.csv
    title: COUNT API 단계별 측정 원본
  - id: pool40-csv
    resource: ../../results/count-pool40.csv
    title: pool 40 재측정 원본
---

# 호출당 비용이 큰 쿼리는 처리 한계를 계산해 두고, 넘은 뒤에는 pool을 늘려도 풀리지 않는다

DB CPU에 묶인 쿼리의 처리 한계는 `vCPU 수 × 1000 / pg_stat_statements.mean_exec_time(ms)`로 계산한다. 1코어, 평균 19.5ms인 COUNT는 약 51 RPS였고, 40 RPS(한계의 78%)까지 API latency는 10 RPS와 같은 22ms 안팎이라 latency만으로는 여유를 판단할 수 없었다.[^count-csv]

한계를 넘으면 대기열이 API의 pool에 쌓여, 같은 pool을 쓰는 1ms짜리 PK 조회도 초 단위로 느려졌다. pool을 10에서 40으로 늘리면 대기가 DB의 CPU 대기열로 옮겨 가 평균 실행 시간이 152ms에서 619ms로 늘었고 COUNT p50은 그대로, p99는 나빠졌다.[^pool40-csv] client timeout은 서버의 handler를 취소하지 않아 포기된 요청도 DB에서 실행되었다.

포화 대응은 호출당 비용을 줄이거나(카운터 테이블, 캐시, 상한 COUNT) DB CPU를 늘리는 것이고, 당장 바꿀 수 없으면 비싼 API를 별도 pool이나 동시 실행 제한으로 격리해 다른 API로 대기가 번지지 않게 한다. 격리 방식은 아직 측정하지 않았다. 관련 핸즈온: [DB 커넥션풀 크기 조절](../../../db_connection_pool/README.md).
