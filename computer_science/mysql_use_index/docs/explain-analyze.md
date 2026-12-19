# 1분 실습으로 실행 계획에서 예상과 실제 비교하기

주문 10건을 반환하려고 MySQL이 몇 행을 읽었는지 확인합니다. `EXPLAIN`은 실행 계획과 예상치를 보여 줍니다. [EXPLAIN ANALYZE](https://dev.mysql.com/doc/refman/8.4/en/explain.html#explain-analyze)는 쿼리를 실제로 실행해 각 단계에서 처리한 행 수와 걸린 시간도 보여 줍니다.

**목차**

- [두 쿼리 실행하기](#두-쿼리-실행하기)
- [출력에서 세 곳 비교하기](#출력에서-세-곳-비교하기)

## 두 쿼리 실행하기

**0~20초** — [실습 환경 준비](./setup.md)를 마친 뒤 `computer_science/mysql_use_index`에서 아래 블록을 한 번 실행합니다. 12월 13일 0시부터 들어온 주문 중 주문 번호가 가장 작은 10건을 조회합니다. 두 번째 쿼리에만 날짜 인덱스 힌트를 붙였습니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop --raw <<'SQL'
EXPLAIN ANALYZE
SELECT id, customer_id, amount, created_at
FROM orders
WHERE created_at >= '2026-12-13'
ORDER BY id LIMIT 10;

EXPLAIN ANALYZE
SELECT id, customer_id, amount, created_at
FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-12-13'
ORDER BY id LIMIT 10;
SQL
```

## 출력에서 세 곳 비교하기

**20~40초** — 각 실행 계획의 맨 아래에서 위로 읽습니다. 아래는 MySQL 8.4.7에서 실행한 결과의 일부입니다. 첫 번째 괄호의 `rows`는 예상치이고 두 번째 괄호의 `rows`는 해당 단계가 실제로 내보낸 행 수입니다. 이 예시는 각 단계가 한 번씩 실행됐습니다(`loops=1`).

```text
Index scan on orders using PRIMARY
  (cost=10.6 rows=2719) (actual time=2.03..548 rows=1.99e+6 loops=1)
```

| 읽는 위치 | 힌트 없음 | USE INDEX (idx_created_at) |
| --- | --- | --- |
| 맨 아래 스캔 | `PRIMARY`에서 2,719행 예상, 실제 약 199만 행 | `idx_created_at`에서 7,041행 예상, 실제 7,041행 |
| 가운데 단계 | `Filter`로 날짜 확인 | `Sort`로 주문 번호 정렬 |
| 맨 위 `Limit` | 10행, `actual time=611..611` | 10행, `actual time=6.72..6.72` |

**40~60초** — 맨 위 `Limit`의 `actual time`에서 `..` 앞은 첫 행까지, 뒤는 마지막 행까지 걸린 시간(ms)입니다. 이 실행에서는 10건을 얻기까지 각각 611ms와 6.72ms가 걸렸습니다. 상위 단계 시간에 하위 단계 시간이 포함되므로 각 줄의 시간을 더하지 않습니다.

왜 정렬이 추가된 쪽이 더 빨랐을까요? 날짜 인덱스에서 시작 위치를 찾으면 앞쪽 약 199만 행을 건너뜁니다. 이번에는 7,041건에서 주문 번호가 작은 10건을 고르는 편이 빨랐습니다.

두 쿼리는 버퍼 풀을 공유하고 `EXPLAIN ANALYZE` 자체에도 측정 비용이 듭니다. 한 번의 시간 차이로 개선 배수를 확정하기 어렵습니다. [10분 실습](../README.md#10분-실습으로-날짜와-실행-경로-비교하기)에서 쿼리마다 MySQL을 재시작해 실행 시간과 페이지 읽기량을 비교하고, 시작일을 1월 2일로 바꿔 확인합니다.
