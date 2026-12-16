# 2. USE INDEX는 optimizer의 후보를 좁히고, 통계가 모르는 데이터 위치를 사람이 알려 준다

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | MySQL index hint `USE INDEX`, `FORCE INDEX` |
| 쓰는 도구 | `EXPLAIN`, `EXPLAIN ANALYZE`, [`measure.sh`](../measure.sh) |
| 입력 | `orders` 200만 행, `idx_created_at`, PRIMARY 560MB, buffer pool 256MB |
| 작업 | 1. hint 없는 실행 계획 확인, 2. 실제 읽은 행과 page 측정, 3. `USE INDEX` 적용과 측정, 4. `USE INDEX`와 `FORCE INDEX` 비교, 5. hint 없이 고치는 방법 확인, 6. `optimizer_trace`로 계획이 바뀌는 단계 확인 |
| 달성할 것 | optimizer가 틀리는 조건을 수치로 설명하고, hint가 이득인 경우와 손해인 경우를 구분하는 근거 확보 |

## USE INDEX는 인덱스를 강제하지 않고 후보 목록을 줄인다

`USE INDEX (idx)`는 테이블 이름 바로 뒤에 붙는 MySQL 고유 문법이고, "이 테이블에서 행을 찾을 때 나열한 인덱스만 고려하라"는 뜻입니다. 내비게이션에 "이 도로만 후보로 삼아라"고 제한을 거는 것과 같습니다. 경로를 계산하는 주체는 여전히 내비게이션이고, 후보로 남은 도로가 막혀 있으면 내비게이션은 그 도로를 쓰지 않습니다. MySQL에서는 남은 후보가 테이블 풀 스캔보다 비싸다고 판단되면 optimizer가 풀 스캔을 고릅니다.

index hint는 세 가지이고, 차이는 optimizer에게 남기는 재량의 크기입니다.

| hint | optimizer가 받는 지시 | 풀 스캔 가능 여부 |
| --- | --- | --- |
| `USE INDEX (a, b)` | 나열한 인덱스만 후보로 삼는다 | 가능. 더 싸다고 판단하면 풀 스캔을 고름 |
| `FORCE INDEX (a)` | `USE INDEX`와 같되, 풀 스캔을 매우 비싸다고 가정한다 | 지정한 인덱스로 행을 찾을 방법이 없을 때만 |
| `IGNORE INDEX (a)` | 나열한 인덱스를 후보에서 뺀다 | 가능 |
| `USE INDEX ()` | 어떤 인덱스도 쓰지 않는다 | 풀 스캔만 남음 |

이 시나리오가 다루는 범위는 단일 테이블 쿼리의 인덱스 선택입니다. JOIN 순서를 바꾸는 hint와 `FOR JOIN`, `FOR ORDER BY`, `FOR GROUP BY` 범위 지정은 다루지 않습니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| index hint | `FROM` 절의 테이블 뒤에 붙여 optimizer의 인덱스 후보를 바꾸는 문법 | `FROM orders USE INDEX (idx_created_at)` |
| optimizer hint | `/*+ ... */` 주석 형태의 hint. MySQL 8.0.20부터 index hint를 대체하는 `INDEX`, `JOIN_INDEX` 등을 제공 | `SELECT /*+ INDEX(orders idx_created_at) */ ...` |
| range scan | 인덱스에서 조건 범위의 시작 위치로 내려가 끝까지 옆으로 읽는 방식. `EXPLAIN`의 `type: range` | `created_at >= '2026-12-13'` 범위의 7,041항목 |
| index scan | 인덱스 전체를 순서대로 읽는 방식. `type: index` | PRIMARY를 `id` 순서로 읽음 |
| filesort | 인덱스 순서를 쓰지 못할 때 읽은 행을 따로 정렬하는 단계. `Extra: Using filesort` | 7,041행을 `id`로 정렬 |
| `prefer_ordering_index` | `ORDER BY ... LIMIT` 쿼리에서 정렬 순서와 같은 인덱스를 우선하는 optimizer 동작을 켜고 끄는 `optimizer_switch` 플래그. 8.0.21에 추가, 기본값 `on` | PRIMARY 선택의 원인 |

## 통계는 행의 개수를 알지만 위치는 모른다

이 실습의 쿼리는 "12월 13일 이후 주문 중 `id`가 가장 작은 10건"을 찾습니다. 전날 주문을 `id` 순서로 나눠 처리하는 배치의 첫 페이지에 해당합니다.

Optimizer에게는 두 가지 계획이 있습니다. 첫째는 `idx_created_at`에서 조건 범위를 읽고 `id`로 정렬하는 계획이고, 둘째는 PRIMARY를 `id` 순서로 읽다가 조건에 맞는 행이 10개 모이면 멈추는 계획입니다. 둘째 계획은 정렬이 필요 없고, 조건에 맞는 행이 테이블 앞쪽에서 일찍 나오면 몇 page만 읽고 끝납니다.

Optimizer는 조건에 맞는 행이 7,041건(전체의 0.35%)이라는 것을 인덱스 통계로 압니다. 그리고 이 행들이 테이블 전체에 고르게 퍼져 있다고 가정합니다. 그 가정에서는 PRIMARY를 2,719행쯤 읽으면 10건이 채워집니다. 실제 데이터는 그렇지 않습니다. `created_at`은 `id`와 함께 증가하므로 12월 13일 이후의 행은 PRIMARY의 맨 끝에 몰려 있고, 앞에서부터 읽으면 199만 행을 지나야 첫 행을 만납니다.

이 오차는 `ANALYZE TABLE`로 통계를 새로 만들어도 사라지지 않습니다. 통계에 "조건에 맞는 행이 PK 순서로 어디에 있는가"라는 항목이 없기 때문입니다. hint는 optimizer가 가질 수 없는 이 정보를 사람이 대신 넣는 수단입니다.

## hint 말고도 같은 문제를 푸는 방법이 있다

| 방법 | 적용 범위 | 고려할 점 |
| --- | --- | --- |
| index hint `USE INDEX` | 쿼리 하나 | 인덱스 이름이 SQL에 박힘. 인덱스를 지우면 쿼리가 오류를 냄 |
| optimizer hint `/*+ INDEX(...) */` | 쿼리 하나 | 8.0.20 이상. MySQL 문서는 index hint가 향후 deprecated될 것으로 예상하라고 안내함 |
| `optimizer_switch='prefer_ordering_index=off'` | 세션 또는 서버 전체 | 정렬 인덱스 우선이 유리했던 다른 쿼리도 함께 바뀜 |
| 쿼리 재작성 (`ORDER BY created_at, id`) | 쿼리 하나 | 정렬 기준이 바뀌므로 결과가 같다는 것을 데이터로 확인해야 함 |

정답은 없습니다. 쿼리를 고칠 수 있으면 재작성이 인덱스 이름에 의존하지 않아 가장 오래 버팁니다. ORM이 만든 쿼리처럼 구조를 바꾸기 어려우면 hint가 현실적입니다. 실습 5단계에서 이 방법들을 같은 쿼리에 적용합니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| `orders` PRIMARY | `id` 순서의 clustered index. 35,840 page(560MB) |
| `idx_created_at` | `(created_at)` secondary index. 2,661 page(42MB) |
| Optimizer | 통계로 두 계획의 비용을 추정해 하나를 고름 |
| `measure.sh` | 실행 시간, `Innodb_pages_read` 증가분, `Handler_read_*`를 함께 출력. 사용법은 [실습 환경 준비](./setup.md#measuresh-사용법) |

## 흐름

같은 쿼리가 hint 유무에 따라 서로 다른 B+Tree를 읽는 과정입니다.

```mermaid
flowchart TD
  Q["WHERE created_at >= '2026-12-13'<br/>ORDER BY id LIMIT 10"] --> O{"Optimizer"}
  O -- "hint 없음: 정렬 없는 계획이<br/>더 싸다고 추정" --> A1["PRIMARY를 id 1부터 순서대로 읽음"]
  A1 --> A2["1,993,008행을 읽고 조건 검사"]
  A2 --> A3["10건 반환<br/>35,631 page, 1,152ms"]
  O -- "USE INDEX (idx_created_at):<br/>PRIMARY 순서 스캔이 후보에서 빠짐" --> B1["idx_created_at range scan<br/>7,041항목"]
  B1 --> B2["항목마다 PRIMARY 조회"]
  B2 --> B3["id로 filesort"]
  B3 --> B4["10건 반환<br/>165 page, 27ms"]
```

## 실습

[실습 환경 준비](./setup.md)로 컨테이너를 띄운 상태에서 workspace 루트에서 실행합니다. 이 시나리오는 데이터를 바꾸지 않습니다. 시간과 `disk_reads`의 끝자리는 실행마다 조금씩 달라집니다.

### 1. hint 없는 쿼리의 실행 계획 확인

Optimizer가 어느 인덱스를 고르고 몇 행을 읽을 것으로 추정하는지 `EXPLAIN`으로 확인합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;" 2>/dev/null
```

```text
+----+-------------+--------+------------+-------+----------------+---------+---------+------+------+----------+-------------+
| id | select_type | table  | partitions | type  | possible_keys  | key     | key_len | ref  | rows | filtered | Extra       |
+----+-------------+--------+------------+-------+----------------+---------+---------+------+------+----------+-------------+
|  1 | SIMPLE      | orders | NULL       | index | idx_created_at | PRIMARY | 8       | NULL | 2719 |     0.37 | Using where |
+----+-------------+--------+------------+-------+----------------+---------+---------+------+------+----------+-------------+
```

`possible_keys`에 `idx_created_at`이 있는데도 `key`는 `PRIMARY`입니다. `rows: 2719`와 `filtered: 0.37`은 "2,719행을 읽으면 그중 0.37%인 10행이 조건에 맞을 것"이라는 추정입니다. `Extra`에 `Using filesort`가 없다는 점이 optimizer가 이 계획을 고른 이유입니다.

### 2. 실제로 읽은 행과 page 측정

추정이 맞는지 buffer pool을 비운 상태에서 실행해 확인합니다. `--cold`가 측정 전에 MySQL을 재시작합니다.

```bash
./measure.sh --cold "SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10"
```

결과 10행 뒤에 붙는 측정 표입니다.

```text
+------------+---------------+------------+
| elapsed_ms | page_requests | disk_reads |
+------------+---------------+------------+
|     1152.3 |         78653 |      35631 |
+------------+---------------+------------+
+--------------------+----------------+
| variable_name      | variable_value |
+--------------------+----------------+
| Handler_read_first | 1              |
| Handler_read_key   | 48             |
| Handler_read_next  | 1993008        |
+--------------------+----------------+
```

`Handler_read_first: 1`은 PRIMARY의 첫 행에서 출발했다는 뜻이고, `Handler_read_next: 1993008`은 그 뒤로 다음 행을 199만 번 요청했다는 뜻입니다. 추정 2,719행의 733배입니다. 결과의 첫 행이 `id = 1992960`이므로, id 1부터 그 앞까지의 행은 모두 읽고 버린 것입니다. `disk_reads: 35631`은 16KB page 기준 약 557MB이고, PRIMARY의 leaf 거의 전부입니다.

같은 명령을 `--cold` 없이 다시 실행해도 `disk_reads`는 25,937이고 시간은 1,011.7ms입니다. PRIMARY가 buffer pool(16,384 page)보다 커서, 읽는 동안 앞쪽 page가 밀려나기 때문입니다.

### 3. USE INDEX 적용 후 실행 계획과 측정

`idx_created_at`만 후보로 남기면 optimizer가 무엇을 고르는지 확인하고, 같은 조건으로 측정합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT id, customer_id, amount, created_at FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;" 2>/dev/null

./measure.sh --cold "SELECT id, customer_id, amount, created_at FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10"
```

```text
+----+-------------+--------+------------+-------+----------------+----------------+---------+------+------+----------+---------------------------------------+
| id | select_type | table  | partitions | type  | possible_keys  | key            | key_len | ref  | rows | filtered | Extra                                 |
+----+-------------+--------+------------+-------+----------------+----------------+---------+------+------+----------+---------------------------------------+
|  1 | SIMPLE      | orders | NULL       | range | idx_created_at | idx_created_at | 5       | NULL | 7041 |   100.00 | Using index condition; Using filesort |
+----+-------------+--------+------------+-------+----------------+----------------+---------+------+------+----------+---------------------------------------+

+------------+---------------+------------+
| elapsed_ms | page_requests | disk_reads |
+------------+---------------+------------+
|       27.3 |         22535 |        165 |
+------------+---------------+------------+
+-------------------+----------------+
| variable_name     | variable_value |
+-------------------+----------------+
| Handler_read_key  | 7089           |
| Handler_read_next | 7081           |
| Sort_rows         | 10             |
+-------------------+----------------+
```

계획이 `type: range`로 바뀌고 `rows: 7041`은 실제 조건에 맞는 행 수와 같습니다. range scan의 추정은 인덱스를 직접 내려가 범위의 양 끝을 확인하는 방식이라 정확합니다. `Using filesort`가 생겼지만 정렬 대상이 7,041행이고 `LIMIT 10`이라 메모리에서 끝납니다(`Sort_rows: 10`).

| | hint 없음 | `USE INDEX (idx_created_at)` | 배율 |
| --- | --- | --- | --- |
| 실행 시간 (cold) | 1,152.3ms | 27.3ms | 42배 |
| 실행 시간 (warm) | 1,011.7ms | 15.8ms | 64배 |
| 디스크에서 읽은 page (cold) | 35,631 | 165 | 216배 |
| `Handler_read_next` | 1,993,008 | 7,081 | 281배 |

Optimizer가 피하려던 filesort는 이 쿼리에서 가장 싼 부분이었습니다. `Handler_read_key`와 `Handler_read_next`의 40여 회는 재시작 직후 data dictionary를 읽는 비용이고, warm 실행에서는 각각 7,044와 7,041입니다.

### 4. USE INDEX와 FORCE INDEX의 차이 확인

hint가 손해가 되는 조건도 같은 테이블에서 확인합니다. 6월 이후 주문의 금액 합계는 테이블의 절반 이상인 113만 행을 읽어야 하는 쿼리입니다. hint 없음, `USE INDEX`, `FORCE INDEX` 세 가지의 계획을 한 번에 봅니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT SUM(amount) FROM orders WHERE created_at >= '2026-06-01 00:00:00';
EXPLAIN SELECT SUM(amount) FROM orders USE INDEX (idx_created_at) WHERE created_at >= '2026-06-01 00:00:00';
EXPLAIN SELECT SUM(amount) FROM orders FORCE INDEX (idx_created_at) WHERE created_at >= '2026-06-01 00:00:00';" 2>/dev/null
```

세 출력에서 `type`, `key`, `rows`, `Extra`만 옮기면 다음과 같습니다.

```text
hint 없음    | type: ALL   | key: NULL           | rows: 1914538 | Using where
USE INDEX    | type: ALL   | key: NULL           | rows: 1914538 | Using where
FORCE INDEX  | type: range | key: idx_created_at | rows:  957269 | Using index condition; Using MRR
```

`USE INDEX (idx_created_at)`를 붙였는데도 optimizer는 풀 스캔을 골랐습니다. 후보는 `idx_created_at` 하나로 줄었지만, 113만 행마다 PRIMARY를 조회하는 비용이 풀 스캔보다 크다고 계산했기 때문입니다. `FORCE INDEX`는 풀 스캔 비용을 매우 크게 가정하므로 인덱스를 씁니다. 세 쿼리를 각각 `./measure.sh --cold "<쿼리>"`로 측정한 결과입니다.

| | 계획 | 실행 시간 | `page_requests` | `disk_reads` |
| --- | --- | --- | --- | --- |
| hint 없음 | 풀 스캔 | 972.8ms | 73,140 | 35,762 |
| `USE INDEX (idx_created_at)` | 풀 스캔 | 1,005.7ms | 73,140 | 35,762 |
| `FORCE INDEX (idx_created_at)` | range scan | 2,545.7ms | 3,595,275 | 21,590 |

`FORCE INDEX`는 디스크에서 읽은 page가 더 적은데도 2.6배 느립니다. `page_requests`가 359만 회로 49배 늘었기 때문입니다. 113만 행마다 PRIMARY의 root부터 leaf까지 page 3개를 다시 요청한 결과입니다. 이 쿼리에서는 optimizer의 판단이 옳았고, 사람이 인덱스를 강제한 쪽이 틀렸습니다. `USE INDEX`가 `FORCE INDEX`보다 안전한 이유가 여기에 있습니다. `USE INDEX`는 optimizer가 명백히 손해인 계획을 거부할 여지를 남깁니다.

### 5. hint 없이 같은 결과를 얻는 방법 확인

1단계의 쿼리를 hint 대신 다른 세 가지 방법으로 고쳐 계획을 확인합니다. 첫째는 optimizer hint, 둘째는 `prefer_ordering_index` 끄기, 셋째는 `ORDER BY`를 인덱스 순서에 맞추는 재작성입니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT /*+ INDEX(orders idx_created_at) */ id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;

SET optimizer_switch = 'prefer_ordering_index=off';
EXPLAIN SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;
SET optimizer_switch = 'prefer_ordering_index=on';

EXPLAIN SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY created_at, id LIMIT 10;" 2>/dev/null
```

```text
optimizer hint               | type: range | key: idx_created_at | rows: 7041 | Using index condition; Using MRR; Using filesort
prefer_ordering_index=off    | type: range | key: idx_created_at | rows: 7041 | Using index condition; Using MRR; Using filesort
ORDER BY created_at, id      | type: range | key: idx_created_at | rows: 7041 | Using index condition
```

세 방법 모두 `idx_created_at` range scan을 고릅니다. `prefer_ordering_index=off`만으로 계획이 바뀐다는 사실은 1단계의 PRIMARY 선택이 이 플래그가 켜 둔 동작에서 나왔다는 것을 보여 줍니다. `SET`은 그 세션에만 적용되므로 다른 연결에는 영향이 없습니다.

셋째 방법에는 `Using filesort`가 없습니다. secondary index의 항목은 `(created_at, id)` 순서로 정렬되어 있으므로, `ORDER BY created_at, id`는 인덱스를 읽는 순서 그대로입니다. 범위의 첫 10항목만 읽고 멈춥니다.

```bash
./measure.sh --cold "SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY created_at, id LIMIT 10"
```

```text
+------------+---------------+------------+
| elapsed_ms | page_requests | disk_reads |
+------------+---------------+------------+
|        6.3 |          2976 |         27 |
+------------+---------------+------------+
```

6.3ms로, `USE INDEX`의 27.3ms보다도 빠릅니다. 다만 이 재작성은 정렬 기준을 바꿉니다. 이 데이터에서는 `created_at`이 `id`와 같은 순서로 증가해 결과 10행이 같았지만, 주문 시각이 `id` 순서와 어긋나는 테이블에서는 다른 행이 나옵니다. 결과가 같다는 보장은 SQL이 아니라 데이터에서 나오므로, 적용 전에 그 전제를 확인해야 합니다.

### 6. optimizer_trace로 계획이 바뀌는 단계 확인

Optimizer가 어느 단계에서 PRIMARY를 골랐는지는 `optimizer_trace`가 보여 줍니다. 세션에서 trace를 켜고 쿼리를 실행한 뒤 `information_schema.optimizer_trace`를 읽습니다. 출력이 9KB 정도의 JSON이라 필요한 키만 `grep`으로 추립니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -N -r -e "
SET optimizer_trace = 'enabled=on';
SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;
SELECT trace FROM information_schema.optimizer_trace;" 2>/dev/null \
  | grep -E '"(rows_for_plan|cost_for_plan|access_type|recheck_reason|index_provides_order|plan_changed)"'
```

`grep`이 추린 줄입니다.

```text
                    "rows_for_plan": 7041,
                    "cost_for_plan": 5704.42,
                      "access_type": "range",
                "rows_for_plan": 7041,
                "cost_for_plan": 6408.52,
                    "recheck_reason": "low_limit",
                "index_provides_order": true,
                "plan_changed": true,
                "access_type": "index"
```

`cost_for_plan`은 실행할 때마다 조금씩 달라집니다. trace의 `range_scan_alternatives`에는 `"in_memory": 0.02`처럼 그 인덱스의 page가 buffer pool에 올라와 있는 비율이 함께 기록되고, optimizer는 이 비율을 비용에 반영합니다. 아래는 재시작 뒤 첫 실행에서 저장한 trace 전체([`results/optimizer-trace-no-hint.json`](../results/optimizer-trace-no-hint.json))에서 단계별 핵심 값을 옮긴 것입니다.

```text
rows_estimation
  table_scan                    rows: 1914538, cost: 218654
  range_scan_alternatives       index: idx_created_at, rows: 7041, cost: 6025.98, chosen: true
considered_execution_plans
  best_access_path              access_type: range, used_index: idx_created_at, cost: 6730.08, chosen: true
attaching_conditions_to_tables
  rechecking_index_usage        recheck_reason: low_limit, limit: 10, row_estimate: 7041
reconsidering_access_paths_for_index_ordering
  index_order_summary           index: PRIMARY, index_provides_order: true, plan_changed: true, access_type: index
```

비용을 비교하는 단계(`considered_execution_plans`)까지 optimizer의 결론은 `idx_created_at` range scan이었습니다. 풀 스캔 218,654에 비해 6,730으로, 3단계에서 `USE INDEX`로 얻은 계획과 같습니다. 계획은 그 뒤의 `reconsidering_access_paths_for_index_ordering`에서 바뀝니다. `LIMIT 10`이 추정 행 수 7,041보다 훨씬 작다는 이유(`low_limit`)로 정렬 순서의 인덱스를 다시 검토하고, PRIMARY를 2,719행만 읽으면 된다는 추정으로 `plan_changed: true`를 기록합니다. 2,719는 10 ÷ (7,041 ÷ 1,914,538)이고, 조건에 맞는 행이 고르게 퍼져 있다는 가정의 결과입니다.

같은 trace를 `USE INDEX (idx_created_at)`를 붙여 뽑으면([`results/optimizer-trace-use-index.json`](../results/optimizer-trace-use-index.json)) 마지막 단계만 달라집니다.

```text
reconsidering_access_paths_for_index_ordering
  index_order_summary           index: idx_created_at, index_provides_order: false, plan_changed: false
considering_tmp_tables
  adding_sort_to_table: orders
```

`FOR` 절 없이 쓴 index hint는 행 조회뿐 아니라 `ORDER BY` 처리에도 적용되므로, 재검토 단계가 볼 수 있는 인덱스에서 PRIMARY가 빠집니다. hint는 앞 단계의 비용 계산을 고친 것이 아닙니다. 비용 계산은 처음부터 옳았고, hint는 마지막 단계의 뒤집기를 막았습니다. 5단계의 `prefer_ordering_index=off`가 같은 효과를 낸 이유도 이 단계를 끄기 때문입니다.

## 부록. 실무에서 얻는 것

hint를 붙일지 판단하는 근거는 `EXPLAIN`의 `rows`와 실제 `Handler_read_*`의 차이입니다. 이 실습에서 그 차이는 2,719 대 1,993,008이었습니다. 두 값이 비슷한데 쿼리가 느리다면 인덱스 선택의 문제가 아니므로 hint로 풀리지 않습니다.

`WHERE`의 컬럼과 `ORDER BY`의 컬럼이 다르고 `LIMIT`이 작은 쿼리는 이 문제의 전형입니다. Optimizer는 정렬 순서의 인덱스를 읽으며 일찍 멈추는 계획을 선호하고, 그 계획의 비용은 조건에 맞는 행이 정렬 순서의 어디에 있느냐에 따라 수백 배 달라집니다. 같은 쿼리가 `ORDER BY id DESC`였다면 PRIMARY를 뒤에서부터 읽어 곧바로 10건을 찾았을 것이고, 그때는 optimizer의 선택이 최선입니다. 날짜 조건의 값이 바뀌면 계획도 바뀝니다. 이 실습에서 조건을 `'2026-12-14 00:00:00'`으로 바꾸면 optimizer는 hint 없이도 `idx_created_at`을 고릅니다.

hint는 데이터 분포에 대한 그 시점의 지식을 SQL에 고정합니다. 분포가 바뀌면 hint가 낡고, 지정한 인덱스를 지우면 쿼리가 `Key 'idx_created_at' doesn't exist in table 'orders'` 오류로 실패합니다. hint를 넣을 때는 근거가 된 측정값을 코드 주석이나 PR에 함께 남겨 두어야 나중에 걷어낼지 판단할 수 있습니다.

## 참고 문서

1. [MySQL 8.4 Reference Manual: Index Hints](https://dev.mysql.com/doc/refman/8.4/en/index-hints.html)
2. [MySQL 8.4 Reference Manual: Optimizer Hints](https://dev.mysql.com/doc/refman/8.4/en/optimizer-hints.html)
3. [MySQL 8.4 Reference Manual: Switchable Optimizations](https://dev.mysql.com/doc/refman/8.4/en/switchable-optimizations.html)
4. [MySQL 8.4 Reference Manual: LIMIT Query Optimization](https://dev.mysql.com/doc/refman/8.4/en/limit-optimization.html)
5. [MySQL 8.4 Reference Manual: EXPLAIN Output Format](https://dev.mysql.com/doc/refman/8.4/en/explain-output.html)
