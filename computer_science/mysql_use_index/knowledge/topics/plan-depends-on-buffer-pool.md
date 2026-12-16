---
type: Topic
title: MySQL 실행 계획은 통계가 같아도 buffer pool 내용에 따라 바뀔 수 있다
description: 재시작 직후와 PRIMARY가 buffer pool에 올라온 뒤에 같은 COUNT 쿼리의 계획이 covering index와 non-covering index 사이에서 바뀐 관측
tags: [mysql, optimizer, buffer-pool, index-hint]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-15T01:30:00Z }
sources:
  - id: raw
    resource: ../../results/measurements.txt
    title: 계획이 바뀌기 전후의 EXPLAIN과 측정 출력
  - id: cost-model
    resource: https://dev.mysql.com/doc/refman/8.4/en/cost-model.html
    title: MySQL 8.4 Reference Manual, The Optimizer Cost Model
---

# MySQL 실행 계획은 통계가 같아도 buffer pool 내용에 따라 바뀔 수 있다

MySQL 8.4.7에서 `COUNT(*) ... WHERE status = 'paid' AND created_at >= '2026-06-01'`의 계획이 데이터와 통계 변경 없이 두 가지로 나왔다[^raw].

| 상태 | `key` | 시간 |
| --- | --- | --- |
| 재시작 직후 | `idx_status_created` (covering) | 425ms |
| `SELECT SUM(amount) FROM orders USE INDEX ()` 실행 뒤 | `idx_status` (행마다 PRIMARY 조회) | 3,608ms |

재시작하면 다시 첫 번째 계획으로 돌아오고, 풀 스캔을 실행하면 다시 두 번째로 바뀐다. 두 인덱스의 `rows` 추정은 957,269로 같았다.

## 해석과 한계

cost model은 메모리의 page와 디스크의 page에 다른 읽기 비용을 준다[^cost-model]. PRIMARY page가 buffer pool에 올라오면 PRIMARY를 조회하는 계획의 추정 비용이 내려가 역전된 것으로 해석했다. cost model의 어느 항이 역전을 만드는지는 `optimizer_trace`로 확인하지 않았다.

## 다른 핸즈온에 적용할 것

- `EXPLAIN`을 한 번 보고 계획을 확정하지 않는다. 재시작 직후와 부하를 준 뒤에 각각 확인한다.
- 벤치마크 직전에 실행한 쿼리가 다음 쿼리의 계획을 바꿀 수 있다. 측정 순서를 기록한다.
- 같은 앞 컬럼을 가진 인덱스 두 개(`idx_status`, `idx_status_created`)가 함께 있으면 optimizer가 나쁜 쪽을 고를 여지가 생긴다.
