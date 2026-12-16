# 3. COUNT(*)와 USE INDEX의 관계

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | `SELECT COUNT(*)`와 index hint를 함께 썼을 때의 실행 계획과 비용 |
| 사용 도구 | `EXPLAIN`, `EXPLAIN ANALYZE`, [`measure.sh`](../measure.sh), `information_schema.innodb_buffer_page` |
| 입력 | `orders` 200만 행, PRIMARY 560MB, secondary index 4개(39~54MB), buffer pool 256MB |
| 작업 | 1. `WHERE` 없는 `COUNT(*)`의 계획 비교, 2. hint별 측정, 3. 다른 쿼리의 hint가 따라온 경우 측정, 4. buffer pool 상태에 따른 계획 변화 확인, 5. hint로 계획 고정 |
| 달성할 것 | `COUNT(*)`에 붙인 `USE INDEX`가 반환 결과는 바꾸지 않고 순회하는 B+Tree만 바꾼다는 점, 그리고 이 hint가 무의미한 경우·손해인 경우·이득인 경우를 수치로 구분 |

## COUNT(*)는 인덱스 하나를 골라 끝까지 순회한다

InnoDB 테이블에서는 PRIMARY뿐 아니라 모든 secondary index가 테이블의 모든 행에 대해 1:1 항목(NULL 값 포함)을 가집니다. 따라서 `WHERE` 조건이 없는 `COUNT(*)`는 어느 인덱스의 leaf page를 끝까지 순회하며 항목 수를 세어도 결과가 동일합니다. 다만 PRIMARY의 leaf에는 행 전체 데이터(이 실습에서 560MB)가 들어 있고 secondary index의 leaf에는 인덱스 컬럼과 PK만(39~54MB) 들어 있어 전체 page 수가 크게 차이 납니다. 결국 `COUNT(*)`에 붙인 `USE INDEX`는 **"어느 B+Tree를 순회하며 행 수를 셀 것인가"**를 결정하며, 성능 차이는 선택한 B+Tree의 크기와 PRIMARY 추가 조회(PK lookup) 발생 여부에서 결정됩니다.

소프트웨어 엔지니어가 자주 의아해하는 부분은 "DB가 전체 행 수를 변수 하나에 저장해 두고 `O(1)`로 돌려주면 되지 않는가?"입니다. InnoDB는 전체 행 수를 별도 카운터로 저장해 두지 않습니다. InnoDB의 동시성 제어 방식인 **MVCC(Multi-Version Concurrency Control)**에서는 동시에 실행 중인 트랜잭션마다 각자 시작 시점의 데이터 스냅샷을 보므로, 같은 시점이라도 트랜잭션마다 유효한 행 수가 다를 수 있기 때문입니다. 그래서 InnoDB는 `COUNT(*)`가 실행될 때마다 현재 트랜잭션에서 보이는 행을 인덱스를 순회하며 직접 셉니다. MySQL 공식 문서에 따르면, `WHERE` 없는 `COUNT(*)`를 처리할 때 index hint나 optimizer hint로 다른 인덱스를 지정하지 않는 한 InnoDB는 크기가 가장 작은 secondary index를 선택해 순회합니다.

이 시나리오가 다루는 범위는 다음과 같습니다.

- 다루는 것: `WHERE`가 없는 `COUNT(*)`, `WHERE`가 있는 `COUNT(*)`, 각각에 index hint를 붙였을 때의 실행 계획과 비용
- 다루지 않는 것: `COUNT(column)`과 `COUNT(DISTINCT ...)`, `GROUP BY` 집계, 동시 호출 수가 늘어날 때의 부하([COUNT 쿼리 호출 수와 DB·API 부하 핸즈온](../../count_query_load/README.md)에서 PostgreSQL로 다룹니다)

### 주요 용어

이 시나리오에서 등장하는 MySQL 및 InnoDB 용어입니다.

| 용어 | 의미 | 이 실습의 예 |
| --- | --- | --- |
| covering index | 쿼리에 필요한 컬럼이 모두 인덱스 안에 있어 PRIMARY를 다시 조회하지 않는 경우 (`Extra: Using index`) | `COUNT(*) ... WHERE customer_id = 4242`를 `idx_customer`만으로 처리 |
| `ref` | 인덱스에서 동등(`=`) 조건에 맞는 항목을 찾아 순회하는 접근 방식 (`type: ref`) | `status = 'paid'`를 `idx_status`로 조회 |
| cold / warm | buffer pool이 비어 디스크 I/O가 발생하는 상태(cold)와, 직전 실행으로 필요한 page가 메모리에 올라온 상태(warm) | `measure.sh --cold`와 이어지는 일반 실행 |
| `innodb_parallel_read_threads` | clustered index(PRIMARY)를 여러 스레드로 병렬 순회할 때 사용하는 스레드 수 (기본값 4) | `USE INDEX (PRIMARY)`를 붙인 `COUNT(*)`에 적용 |
| cost model | optimizer가 실행 계획의 비용을 계산할 때 쓰는 비용 상수 집합. 메모리 page 읽기와 디스크 page 읽기에 서로 다른 비용 가중치를 부여 | buffer pool 상태에 따라 실행 계획이 바뀌는 원인 |

## hint가 없어도 optimizer는 이미 가장 작은 인덱스를 고른다

`WHERE` 조건이 없는 `COUNT(*)`에서는 `USE INDEX`로 성능을 높일 여지가 없습니다. Optimizer가 기본으로 선택하는 가장 작은 secondary index가 이미 최소 page 수를 읽는 최선의 선택이기 때문입니다. 이 상황에서 hint가 바꿀 수 있는 방향은 더 큰 B+Tree를 읽게 만들어 성능을 떨어뜨리는 쪽뿐입니다.

반면 `WHERE` 조건이 붙으면 상황이 달라집니다. 조건을 처리할 수 있는 후보 인덱스가 여러 개일 때 optimizer는 통계와 cost model로 하나를 고르는데, 선택된 인덱스가 covering index인지 아닌지에 따라 PRIMARY 조회가 수십만 번 발생하거나 전혀 발생하지 않습니다. 이 실습에서는 같은 `COUNT(*)` 쿼리의 실행 계획이 buffer pool의 캐시 상태에 따라 달라지면서 응답 시간이 425ms와 3,608ms 사이를 오가는 현상을 확인합니다. 이처럼 실행 계획이 불안정하게 흔들리는 쿼리에서는 hint가 계획을 고정하는 수단이 됩니다.

반대로 hint가 의도치 않게 성능을 망가뜨리는 경우도 있습니다. 실무의 페이지네이션 코드에서 목록 조회 쿼리와 전체 건수 조회(`COUNT(*)`) 쿼리가 같은 `FROM` 절 문자열을 공유하면, 목록 조회의 정렬을 위해 붙여 둔 `USE INDEX`가 `COUNT(*)` 쿼리에도 그대로 복사됩니다. 두 쿼리의 `WHERE` 조건이 같더라도 필요한 인덱스는 다를 수 있습니다.

## 큰 테이블의 행 수를 얻는 방법 비교

운영 환경에서 수백만 행 이상 테이블의 건수를 구할 때는 정확도와 비용 사이의 trade-off를 고려해 방식을 선택합니다.

| 방법 | 정확도 | 비용 | 적합한 상황 |
| --- | --- | --- | --- |
| `SELECT COUNT(*)` | 정확 | 인덱스 하나를 끝까지 순회 | 정확한 건수가 필수일 때. hint 없이 두면 가장 작은 secondary index를 읽음 |
| `information_schema.TABLES.TABLE_ROWS` | 추정치 (이 실습에서 1,914,538, 실제 2,000,000) | 통계 메타데이터만 조회 | UI의 "약 N건" 표시처럼 약간의 오차를 허용할 때 |
| 카운터 테이블 | 정확 | 읽기 1행, 쓰기 트랜잭션마다 카운터 갱신 | 조회가 매우 잦고 쓰기 경합을 감당할 수 있을 때 ([카운터 테이블 시나리오](../../count_query_load/docs/3-counter-table.md) 참고) |

## 실습 대상 컴포넌트

| 컴포넌트 | 역할 |
| --- | --- |
| PRIMARY | 행 전체가 저장된 clustered index. 35,840 page(560MB) |
| `idx_customer` | `(customer_id)` secondary index. 2,468 page(39MB)로 테이블에서 가장 작은 인덱스 |
| `idx_status` | `(status)` secondary index. 2,725 page(43MB) |
| `idx_status_created` | `(status, created_at)` 복합 secondary index. 3,431 page(54MB) |
| Buffer pool | 256MB(16,384 page). PRIMARY 전체가 들어가지 않는 크기 |

## 실행 경로 분기

`COUNT(*)` 쿼리가 `WHERE` 조건과 index hint에 따라 서로 다른 B+Tree를 읽게 되는 분기는 다음과 같습니다.

```mermaid
flowchart TD
  Q["SELECT COUNT(*) FROM orders ..."] --> W{"WHERE가 있는가?"}
  W -- "없음" --> H1{"index hint"}
  H1 -- "없음 또는 USE INDEX (idx_customer)" --> S1["가장 작은 idx_customer 전체를 읽음<br/>2,160 page"]
  H1 -- "USE INDEX (PRIMARY)" --> S2["PRIMARY 전체를 읽음<br/>35,797 page"]
  W -- "있음" --> H2{"후보 인덱스가<br/>조건을 처리할 수 있는가?"}
  H2 -- "가능, covering" --> S3["인덱스의 조건 범위만 읽음"]
  H2 -- "가능, covering 아님" --> S4["인덱스 범위 + 행마다 PRIMARY 조회"]
  H2 -- "불가능: hint가 맞는 인덱스를 뺌" --> S5["PRIMARY 풀 스캔"]
```

## 실습

[실습 환경 준비](./setup.md)에 따라 컨테이너를 띄운 상태에서 workspace 루트에서 실행합니다. 이 시나리오는 읽기 쿼리만 실행하므로 데이터를 변경하지 않습니다.

### 1. WHERE 없는 COUNT(*)의 hint별 실행 계획 비교

hint 없음, 가장 작은 인덱스(`idx_customer`) 지정, `PRIMARY` 지정의 세 가지 실행 계획을 나란히 확인합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT COUNT(*) FROM orders;
EXPLAIN SELECT COUNT(*) FROM orders USE INDEX (idx_customer);
EXPLAIN SELECT COUNT(*) FROM orders USE INDEX (PRIMARY);" 2>/dev/null
```

세 `EXPLAIN` 출력에서 핵심 컬럼(`type`, `key`, `rows`, `Extra`)만 정리하면 다음과 같습니다.

```text
hint 없음                 | type: index | key: idx_customer | rows: 1914538 | Using index
USE INDEX (idx_customer)  | type: index | key: idx_customer | rows: 1914538 | Using index
USE INDEX (PRIMARY)       | type: index | key: PRIMARY      | rows: 1914538 | Using index
```

hint를 붙이지 않았을 때 optimizer는 `idx_customer`를 선택했습니다. [실습 환경 준비](./setup.md#동작-확인)에서 확인한 5개 인덱스 중 가장 크기가 작은 인덱스입니다. `USE INDEX (idx_customer)`는 optimizer가 이미 선택한 계획을 중복 지정한 것에 불과합니다.

참고로 `COUNT(*)`가 어느 인덱스를 순회하는지는 `EXPLAIN`으로만 확인할 수 있습니다. `EXPLAIN ANALYZE`는 이 쿼리에 대해 사용한 인덱스 이름을 출력하지 않습니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN ANALYZE SELECT COUNT(*) FROM orders;" 2>/dev/null
```

`EXPLAIN ANALYZE` 실행 결과는 다음과 같이 요약된 한 줄만 출력됩니다.

```text
-> Count rows in orders  (actual time=369..369 rows=1 loops=1)
```

### 2. 세 가지 hint의 cold와 warm 측정

세 쿼리를 각각 buffer pool이 비어 있는 상태(`--cold`)에서 한 번, 캐시가 채워진 상태(warm)에서 이어서 한 번 더 측정합니다. 아래는 첫 번째 쿼리의 실행 예시이며, 나머지 두 쿼리도 같은 방식으로 측정합니다.

```bash
./measure.sh --cold "SELECT COUNT(*) FROM orders"
./measure.sh "SELECT COUNT(*) FROM orders"
```

세 쿼리의 cold·warm 측정 결과는 다음과 같습니다.

| 쿼리 | cold 시간 | cold `disk_reads` | warm 시간 | warm `disk_reads` |
| --- | --- | --- | --- | --- |
| `COUNT(*)` | 320.8ms | 2,160 | 194.2ms | 0 |
| `COUNT(*) ... USE INDEX (idx_customer)` | 332.2ms | 2,160 | 189.0ms | 0 |
| `COUNT(*) ... USE INDEX (PRIMARY)` | 589.9ms | 35,797 | 354.7ms | 26,101 |

위 두 행은 측정 오차 범위 내에서 동일합니다. 반면 `USE INDEX (PRIMARY)`는 디스크에서 읽은 page 수가 16.6배 많고 실행 시간은 1.8배 깁니다. 가장 결정적인 차이는 warm 실행의 `disk_reads`입니다. `idx_customer`(39MB)는 한 번 읽으면 buffer pool(256MB)에 전부 상주하므로 두 번째 실행부터는 디스크를 전혀 읽지 않습니다. 반대로 PRIMARY(560MB)는 buffer pool에 다 들어가지 않으므로 실행할 때마다 26,000여 page를 디스크에서 다시 읽어야 하고, 그 과정에서 다른 쿼리가 캐싱해 둔 유용한 page들까지 buffer pool에서 밀어냅니다.

디스크 page 수가 16.6배 차이 나는데도 실행 시간 차이가 1.8배에 그친 이유는 두 경로의 내부 실행 방식이 다르기 때문입니다. `idx_customer`로 셀 때는 `Handler_read_next`가 2,000,040으로, executor가 handler API를 통해 항목을 하나씩 요청합니다. 반면 `USE INDEX (PRIMARY)`일 때는 `Handler_read_next`가 40에 불과하며, InnoDB가 스토리지 엔진 내부에서 clustered index를 `innodb_parallel_read_threads`(기본값 4)개의 스레드로 나누어 병렬 순회합니다. 이 병렬 읽기가 clustered index에만 적용된다는 점은 MySQL 공식 문서에 명시되어 있으며, handler 호출 횟수의 극적인 차이는 이 실습의 실측 결과입니다.

### 3. 다른 쿼리의 hint가 COUNT 쿼리에 따라온 경우 측정

이번에는 특정 고객(`customer_id = 4242`)의 주문 수를 세는 쿼리를 실행합니다. 먼저 hint 없이 실행하고, 이어서 목록 조회 쿼리(`ORDER BY created_at`)에 쓰던 `USE INDEX (idx_created_at)`가 그대로 붙어 온 상황을 재현합니다.

```bash
./measure.sh --cold "SELECT COUNT(*) FROM orders WHERE customer_id = 4242"
./measure.sh --cold "SELECT COUNT(*) FROM orders USE INDEX (idx_created_at) WHERE customer_id = 4242"
```

두 실행의 측정 결과와 handler 호출 횟수입니다. 두 쿼리 모두 반환하는 건수는 20으로 같습니다.

```text
hint 없음
| elapsed_ms | page_requests | disk_reads |
|        2.2 |           127 |          4 |
| Handler_read_key  | 48 |
| Handler_read_next | 60 |

USE INDEX (idx_created_at)
| elapsed_ms | page_requests | disk_reads |
|      949.2 |         71738 |      35747 |
| Handler_read_rnd_next | 2000001 |
```

hint가 없으면 optimizer는 `idx_customer`를 사용해 `customer_id = 4242`에 해당하는 20개 항목만 읽고 즉시 종료합니다. 하지만 `USE INDEX (idx_created_at)`가 붙으면 후보가 `idx_created_at` 하나로 제한되는데, 이 인덱스에는 `customer_id` 컬럼이 들어 있지 않아 `WHERE` 조건을 처리할 수 없습니다. 결국 optimizer에게 남은 유일한 선택지는 PRIMARY 전체 풀 스캔(`type: ALL`, `possible_keys: NULL`)이며, `Handler_read_rnd_next: 2000001`은 인덱스를 쓰지 않고 테이블의 모든 행을 순차 스캔했다는 지표입니다.

같은 결과(20건)를 얻는 데 실행 시간은 430배, 디스크 page 읽기는 8,900배 늘었습니다. warm 상태에서는 0.4ms 대 788.5ms로 격차가 더 커집니다. MySQL의 `USE INDEX`는 지정한 인덱스가 쿼리의 `WHERE` 조건에 적합한지 검사하지 않으며, 부적합하더라도 오류나 경고를 발생시키지 않습니다.

### 4. buffer pool 상태에 따라 실행 계획이 바뀌는 현상 확인

이제 `status`와 `created_at` 두 조건을 함께 거는 `COUNT(*)` 쿼리를 실행합니다. 두 컬럼을 모두 포함한 복합 인덱스 `idx_status_created`가 covering index 후보입니다. 먼저 MySQL을 재시작해 buffer pool을 비운 직후 실행 계획과 성능을 측정합니다.

```bash
docker compose restart mysql && docker compose up -d --wait

docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00';" 2>/dev/null

./measure.sh "SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"
```

재시작 직후의 `EXPLAIN`과 측정 결과는 다음과 같습니다.

```text
type: range | key: idx_status_created | rows: 957269 | Using where; Using index

| elapsed_ms | page_requests | disk_reads |
|      425.4 |          3369 |       1297 |
| Handler_read_next | 903197 |
```

Optimizer는 `idx_status_created`를 covering index(`Using index`)로 선택했고, 조건에 맞는 903,193건을 425.4ms 만에 집계했습니다. 이제 `USE INDEX ()`로 모든 인덱스를 배제한 집계 쿼리를 한 번 실행해 강제로 PRIMARY 풀 스캔을 일으켜 buffer pool을 PRIMARY page로 채운 뒤, 완전히 동일한 `EXPLAIN`과 측정을 반복합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
SELECT SUM(amount) FROM orders USE INDEX ();
EXPLAIN SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00';" 2>/dev/null

./measure.sh "SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"
```

PRIMARY 풀 스캔 직후의 `EXPLAIN`과 측정 결과입니다.

```text
type: ref | key: idx_status | rows: 957269 | Using where

| elapsed_ms | page_requests | disk_reads |
|     3607.5 |       6426563 |      28748 |
| Handler_read_next | 1599000 |
```

테이블 데이터와 통계 정보는 전혀 바뀌지 않았는데도 `key`가 `idx_status`로 변경되었습니다. `Extra`에서 `Using index`가 사라졌으므로 더 이상 covering index가 아닙니다. `idx_status`에는 `created_at` 컬럼이 없기 때문에, InnoDB는 `status = 'paid'`에 해당하는 1,599,000행마다 PRIMARY를 다시 조회해 날짜 조건을 확인해야 합니다. 그 결과 `page_requests`가 642만 회로 급증하고 실행 시간은 3,607.5ms로 8.5배 느려졌습니다.

실행 계획이 바뀐 원인은 buffer pool에 적재된 page 구성 변화로 해석할 수 있습니다. MySQL의 cost model은 메모리에서 page를 읽는 비용(`memory_block_read_cost`)과 디스크에서 읽는 비용(`io_block_read_cost`)을 다르게 책정하며, 각 인덱스의 page가 메모리에 얼마나 올라와 있는지 추정해 비용 계산에 반영합니다([시나리오 2의 6단계](./2-use-index-hint.md#6-optimizer_trace로-계획이-바뀌는-단계-확인)에서 본 `in_memory` 필드). 직전 풀 스캔으로 PRIMARY page가 buffer pool에 대량 적재되자, `idx_status`로 PRIMARY를 조회하는 계획의 추정 비용이 낮아지면서 두 계획의 순위가 역전된 것으로 보입니다. 이 실습에서는 재시작과 풀 스캔만으로 계획이 양방향으로 전환되는 현상까지 재현했으며, cost model 내부의 정확히 어느 수식 항이 역전을 일으켰는지는 별도 trace 확인이 필요합니다.

### 5. USE INDEX로 실행 계획 고정

4단계에서 실행 계획이 느린 쪽(`idx_status`)으로 바뀐 상태를 유지한 채, `USE INDEX (idx_status_created)`를 붙여 측정합니다.

```bash
./measure.sh "SELECT COUNT(*) FROM orders USE INDEX (idx_status_created)
WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"
```

측정 결과는 다음과 같습니다.

```text
| elapsed_ms | page_requests | disk_reads |
|      324.2 |          2508 |        478 |
| Handler_read_next | 903193 |
```

`Handler_read_next`가 결과 행 수와 정확히 일치하는 903,193으로 줄어들었습니다. 조건에 맞는 인덱스 항목만 순회했고 PRIMARY는 전혀 읽지 않았습니다. 실행 시간은 324.2ms로 4단계의 3,607.5ms보다 11배 빠르며, 한 번 더 실행하면 `disk_reads`가 0이 되면서 268.2ms까지 내려갑니다.

4~5단계의 결과를 정리하면 다음과 같습니다.

| 상태 | optimizer의 선택 | 실행 시간 |
| --- | --- | --- |
| 재시작 직후, hint 없음 | `idx_status_created` (covering) | 425.4ms |
| buffer pool에 PRIMARY가 올라온 뒤, hint 없음 | `idx_status` (PRIMARY 조회 160만 회) | 3,607.5ms |
| 같은 상태, `USE INDEX (idx_status_created)` | `idx_status_created` (covering) | 324.2ms |

현재 buffer pool에 어느 인덱스의 page가 몇 개 올라와 있는지는 `information_schema.innodb_buffer_page` 뷰로 조회할 수 있습니다. 다만 이 뷰는 buffer pool 전체 메타데이터를 스캔하므로 운영 DB에서는 부하를 유발할 수 있어 주의해야 합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
SELECT index_name, COUNT(*) AS pages_in_buffer_pool
FROM information_schema.innodb_buffer_page
WHERE table_name = '\`shop\`.\`orders\`' GROUP BY index_name;" 2>/dev/null
```

인덱스별 buffer pool 적재 page 수 출력 예시입니다.

```text
+--------------------+----------------------+
| index_name         | pages_in_buffer_pool |
+--------------------+----------------------+
| PRIMARY            |                14137 |
| idx_status         |                  277 |
| idx_created_at     |                    9 |
| idx_status_created |                 1312 |
+--------------------+----------------------+
```

표시되는 page 수는 직전에 어떤 쿼리를 실행했는지에 따라 달라집니다.

## 부록. 실무 적용 기준

코드 리뷰나 운영 장애 분석 중 `COUNT(*)`와 `USE INDEX`가 함께 쓰인 쿼리를 발견하면 **`WHERE` 절의 유무**부터 확인해야 합니다. `WHERE`가 없다면 그 hint는 optimizer의 기본 선택과 같거나 오히려 더 큰 트리를 읽게 만듭니다. 이 실습에서도 가장 작은 인덱스를 다시 적은 hint는 성능 변화가 없었고, `PRIMARY`를 지정한 hint는 실행할 때마다 26,000여 page를 디스크에서 반복해서 읽게 만들었습니다.

`WHERE`가 있다면 **hint가 지정한 인덱스에 `WHERE` 조건의 컬럼이 모두 포함되어 있는지** 확인합니다. 조건 컬럼이 하나도 없으면 풀 스캔으로 떨어지고(3단계), 일부만 있으면 나머지 조건을 확인하기 위해 행마다 PRIMARY를 조회합니다(4단계의 `idx_status`). 조건 컬럼이 모두 들어 있을 때만 covering index로 빠르게 집계할 수 있으며, `EXPLAIN`의 `Extra`에 `Using index`가 표시되는지가 이를 판별하는 기준입니다.

hint로 실행 계획을 고정하는 방법은 계획이 실제로 흔들린다는 사실을 실측으로 확인한 뒤에 선택해야 합니다. 4단계 문제의 더 근본적인 원인은 `idx_status`와 `idx_status_created`가 동시에 존재해 optimizer에게 불리한 후보가 남아 있다는 점입니다. 복합 인덱스 `(status, created_at)`는 선두 컬럼(`status`)만으로 검색하는 쿼리도 그대로 처리할 수 있으므로(leftmost prefix 규칙) `idx_status`의 역할을 대체할 수 있습니다. 실제로 4단계의 느린 상태에서 `ALTER TABLE orders DROP INDEX idx_status`로 중복 인덱스를 제거하고 hint 없이 같은 쿼리를 측정하면, optimizer가 `idx_status_created`를 선택해 406.2ms로 실행됩니다. hint로 계획을 고정할지 중복 인덱스를 정리할지는 `idx_status`에 명시적으로 의존하는 다른 쿼리가 있는지에 따라 판단합니다.

마지막으로 페이지네이션 코드에서 목록 조회 쿼리와 `COUNT(*)` 쿼리가 `FROM` 절 문자열을 공유한다면, hint를 추가할 때 두 쿼리 모두에 대해 각각 `EXPLAIN`을 확인해야 합니다. 3단계의 0.4ms 대 788.5ms는 복사된 hint 한 줄이 만든 차이이며, MySQL은 이런 실수에 대해 아무런 경고를 내지 않습니다.

## 참고 문서

1. [MySQL 8.4 Reference Manual: Aggregate Function Descriptions, COUNT()](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html#function_count)
2. [MySQL 8.4 Reference Manual: Index Hints](https://dev.mysql.com/doc/refman/8.4/en/index-hints.html)
3. [MySQL 8.4 Reference Manual: innodb_parallel_read_threads](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_parallel_read_threads)
4. [MySQL 8.4 Reference Manual: The Optimizer Cost Model](https://dev.mysql.com/doc/refman/8.4/en/cost-model.html)
5. [MySQL 8.4 Reference Manual: The INFORMATION_SCHEMA INNODB_BUFFER_PAGE Table](https://dev.mysql.com/doc/refman/8.4/en/information-schema-innodb-buffer-page-table.html)
