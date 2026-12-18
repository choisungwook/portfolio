---
type: Decision
title: buffer pool을 PRIMARY보다 작게 잡고, 재시작으로 cold 상태를 만들어 page 수로 비교한다
description: USE INDEX 유무의 차이를 시간이 아니라 디스크 page 수로 재현하려고 정한 측정 조건과 이유
tags: [mysql, innodb, index-hint, measurement]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-18T03:30:00Z }
sources:
  - id: compose
    resource: ../../compose.yaml
    title: 측정에 쓴 compose 설정
  - id: measure
    resource: ../../measure.sh
    title: 측정 스크립트
  - id: raw
    resource: ../../results/measurements.txt
    title: 문서에 쓴 측정 원본 출력
---

## 결정

- `innodb-buffer-pool-size=256M`, `orders` PRIMARY는 560MB가 되도록 `memo` 220바이트 padding을 넣는다[^compose].
- buffer pool dump와 load를 끄고, `measure.sh --cold`가 MySQL을 재시작해 cold 상태를 만든다[^measure].
- 비교의 1차 지표는 `Innodb_pages_read` 증가분(디스크 page 수)과 `Handler_read_*`이고, 시간은 보조 지표다.
- 시나리오 2의 성공 사례 날짜 조건은 `'2026-12-13 00:00:00'`으로 고정하고, 남용 사례는 같은 쿼리의 `'2026-12-01'`, `'2026-01-02'`로 만든다.

## 이유

- 테이블이 buffer pool에 전부 들어가면 PRIMARY 풀 스캔도 메모리에서 끝나 차이가 수 배로 줄어든다. 운영 DB처럼 테이블이 메모리보다 큰 조건에서만 warm 실행에서도 디스크 읽기가 남는다(PRIMARY 스캔 warm 26,000 page).
- 시간은 디스크 속도에 따라 달라진다. NVMe에서는 35,000 page를 읽어도 1초 남짓이라, 독자의 장비에서 배율이 달라져도 page 수와 handler 수는 같게 나온다[^raw].
- `Innodb_buffer_pool_reads`는 read-ahead로 읽은 page를 세지 않아 cold 풀 스캔에서 227만 나온다(같은 실행의 `Innodb_pages_read`는 35,747). 디스크 page 수는 `Innodb_pages_read`로 센다.
- `Innodb_buffer_pool_read_requests`는 secondary index로 `COUNT(*)`를 할 때 224,000, PRIMARY 병렬 스캔일 때 77,000으로 나와 읽은 page 수와 반대로 움직인다. 실행 경로가 달라서이므로 이 값만으로 두 계획을 비교하지 않는다.
- 날짜 조건은 optimizer가 PRIMARY를 고르는 가장 좁은 범위다. `'2026-12-14'`(1,281행)에서는 hint 없이도 `idx_created_at`을 고르고, 범위를 넓힐수록 hint의 이득이 줄다가 `'2026-01-02'`에서는 hint 쪽이 106배 느려진다. 그래서 `'2026-12-13'`을 성공 사례로, `'2026-12-01'`과 `'2026-01-02'`를 같은 쿼리의 손익 변화로 쓴다.
- 시간은 날마다 크게 흔들렸다. `'2026-12-01'` hint 없음이 2026-12-15에는 3,461.2ms, 2026-12-18에는 394.3ms였지만 `disk_reads`는 두 번 모두 34,418이었다. 범위별 비교 표는 같은 날 연달아 측정한 값만 한 표에 넣는다.
