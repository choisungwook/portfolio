# 3. COUNT(*)의 USE INDEX는 어느 B+Tree를 셀지 정한다

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | `SELECT COUNT(*)`와 index hint를 함께 썼을 때의 실행 계획과 비용 |
| 쓰는 도구 | `EXPLAIN`, `EXPLAIN ANALYZE`, [`measure.sh`](../measure.sh), `information_schema.innodb_buffer_page` |
| 입력 | `orders` 200만 행, PRIMARY 560MB, secondary index 4개(39~54MB), buffer pool 256MB |
| 작업 | 1. `WHERE` 없는 `COUNT(*)`의 계획 비교, 2. hint별 측정, 3. 다른 쿼리의 hint가 따라온 경우 측정, 4. buffer pool 상태에 따른 계획 변화 확인, 5. hint로 계획 고정 |
| 달성할 것 | `COUNT(*)`에 붙인 `USE INDEX`가 결과는 바꾸지 않고 읽는 B+Tree만 바꾼다는 것, 그 hint가 무의미한 경우와 손해인 경우와 이득인 경우를 수치로 구분 |

## COUNT(*)는 인덱스 하나를 골라 끝까지 읽는다

`COUNT(*)`의 결과는 어느 인덱스로 세어도 같습니다. 모든 인덱스에 행마다 항목이 하나씩 있기 때문입니다. 책의 쪽수를 본문으로 세든 목차 뒤의 색인으로 세든 권수가 같은 것과 비슷하지만, 얇은 색인을 넘기는 쪽이 빠릅니다. `COUNT(*)`에 붙인 `USE INDEX`의 의미는 "어느 B+Tree를 넘기며 셀 것인가"이고, 성능 차이는 그 B+Tree의 크기와 PRIMARY를 추가로 읽는지에서 나옵니다.

InnoDB는 전체 행 수를 저장해 두지 않습니다. MVCC(Multi-Version Concurrency Control)에서는 트랜잭션마다 보이는 행이 달라 "행 수"가 한 값으로 정해지지 않기 때문입니다. 그래서 `COUNT(*)`는 실행할 때마다 인덱스를 읽으며 셉니다. MySQL 문서는 InnoDB가 `COUNT(*)`를 처리할 때, index hint나 optimizer hint가 다른 인덱스를 지시하지 않는 한 가장 작은 secondary index를 읽는다고 설명합니다.

이 시나리오가 다루는 경계는 다음과 같습니다.

- 다루는 것: `WHERE`가 없는 `COUNT(*)`, `WHERE`가 있는 `COUNT(*)`, 각각에 hint를 붙였을 때의 계획과 비용
- 다루지 않는 것: `COUNT(column)`과 `COUNT(DISTINCT ...)`, `GROUP BY`가 있는 집계, 호출 수가 늘 때의 부하([COUNT 쿼리 호출 수와 DB·API 부하 핸즈온](../../count_query_load/README.md)이 PostgreSQL로 다룹니다)

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| covering index | 쿼리에 필요한 컬럼이 모두 인덱스 안에 있어 PRIMARY를 읽지 않는 경우. `Extra: Using index` | `COUNT(*) ... WHERE customer_id = 4242`를 `idx_customer`만으로 처리 |
| ref | 인덱스에서 `=` 조건에 맞는 항목을 찾아 읽는 방식. `type: ref` | `status = 'paid'`를 `idx_status`로 읽음 |
| cold / warm | buffer pool이 비어 있는 상태와 직전 실행으로 page가 올라와 있는 상태 | `measure.sh --cold`와 그다음 실행 |
| `innodb_parallel_read_threads` | clustered index를 병렬로 읽을 때 쓰는 thread 수. 기본값 4 | `USE INDEX (PRIMARY)`를 붙인 `COUNT(*)`에 적용 |
| cost model | optimizer가 계획의 비용을 계산할 때 쓰는 상수 집합. page가 메모리에 있을 때와 디스크에 있을 때의 읽기 비용을 다르게 둠 | buffer pool 상태에 따라 계획이 바뀌는 원인 |

## hint가 없어도 optimizer는 이미 가장 작은 인덱스를 고른다

`WHERE`가 없는 `COUNT(*)`에서는 hint로 얻을 것이 없습니다. Optimizer가 고르는 가장 작은 secondary index가 이미 최선이기 때문입니다. hint가 바꿀 수 있는 방향은 더 큰 B+Tree를 읽게 만드는 쪽뿐입니다.

`WHERE`가 붙으면 사정이 달라집니다. 조건을 처리할 수 있는 인덱스가 여럿이면 optimizer는 통계와 cost model로 하나를 고르고, 그 선택이 covering index인지 아닌지에 따라 PRIMARY 조회가 수십만 번 붙거나 붙지 않습니다. 이 실습에서는 같은 `COUNT(*)`의 계획이 buffer pool 상태에 따라 바뀌어 425ms와 3,608ms를 오갔습니다. 실행 계획이 흔들리는 쿼리에서는 hint가 계획을 고정하는 수단이 됩니다.

반대로 hint가 계획을 망가뜨리는 경로도 있습니다. 목록 쿼리와 `COUNT(*)` 쿼리가 `FROM` 절을 공유하는 페이지네이션 코드에서는, 목록 쿼리를 위해 넣은 hint가 `COUNT(*)` 쿼리에 그대로 따라옵니다. 두 쿼리의 `WHERE`가 같아도 필요한 인덱스는 다를 수 있습니다.

## 큰 테이블의 행 수를 얻는 방법 비교

| 방법 | 정확도 | 비용 | 고려할 점 |
| --- | --- | --- | --- |
| `SELECT COUNT(*)` | 정확 | 인덱스 하나를 전부 읽음 | hint 없이 두면 가장 작은 secondary index를 읽음 |
| `information_schema.TABLES.TABLE_ROWS` | 추정. 이 실습에서 1,914,538(실제 2,000,000) | 통계만 읽음 | 화면의 "약 N건" 표시처럼 오차를 허용할 때 |
| 카운터 테이블 | 정확 | 읽기 한 행, 쓰기마다 갱신 | 쓰기 경합이 생김. [카운터 테이블 시나리오](../../count_query_load/docs/3-counter-table.md) 참고 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| PRIMARY | 행 전체가 든 clustered index. 35,840 page |
| `idx_customer` | `(customer_id)`. 2,468 page로 가장 작은 인덱스 |
| `idx_status` | `(status)`. 2,725 page |
| `idx_status_created` | `(status, created_at)`. 3,431 page |
| Buffer pool | 256MB(16,384 page). PRIMARY 전체가 들어가지 않음 |

## 흐름

`COUNT(*)`가 hint와 `WHERE`에 따라 서로 다른 B+Tree를 읽게 되는 분기입니다.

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

[실습 환경 준비](./setup.md)로 컨테이너를 띄운 상태에서 workspace 루트에서 실행합니다. 이 시나리오는 데이터를 바꾸지 않습니다.

### 1. WHERE 없는 COUNT(*)의 hint별 실행 계획 비교

hint 없음, 가장 작은 인덱스 지정, PRIMARY 지정의 세 가지 계획을 나란히 확인합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT COUNT(*) FROM orders;
EXPLAIN SELECT COUNT(*) FROM orders USE INDEX (idx_customer);
EXPLAIN SELECT COUNT(*) FROM orders USE INDEX (PRIMARY);" 2>/dev/null
```

세 출력에서 `type`, `key`, `rows`, `Extra`만 옮기면 다음과 같습니다.

```text
hint 없음                 | type: index | key: idx_customer | rows: 1914538 | Using index
USE INDEX (idx_customer)  | type: index | key: idx_customer | rows: 1914538 | Using index
USE INDEX (PRIMARY)       | type: index | key: PRIMARY      | rows: 1914538 | Using index
```

hint가 없을 때 optimizer는 `idx_customer`를 골랐습니다. [실습 환경 준비](./setup.md#동작-확인)의 인덱스 크기 표에서 가장 작은 인덱스입니다. `USE INDEX (idx_customer)`는 같은 계획을 다시 적은 것입니다.

어느 인덱스로 세는지는 `EXPLAIN`으로만 확인할 수 있습니다. `EXPLAIN ANALYZE`는 이 쿼리에 인덱스 이름을 보여 주지 않습니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN ANALYZE SELECT COUNT(*) FROM orders;" 2>/dev/null
```

```text
-> Count rows in orders  (actual time=369..369 rows=1 loops=1)
```

### 2. 세 가지 hint의 cold와 warm 측정

세 쿼리를 각각 buffer pool이 빈 상태에서 한 번, 이어서 한 번 더 측정합니다. 첫 번째 쿼리의 명령이고, 나머지 두 쿼리도 같은 방식으로 실행합니다.

```bash
./measure.sh --cold "SELECT COUNT(*) FROM orders"
./measure.sh "SELECT COUNT(*) FROM orders"
```

| 쿼리 | cold 시간 | cold `disk_reads` | warm 시간 | warm `disk_reads` |
| --- | --- | --- | --- | --- |
| `COUNT(*)` | 320.8ms | 2,160 | 194.2ms | 0 |
| `COUNT(*) ... USE INDEX (idx_customer)` | 332.2ms | 2,160 | 189.0ms | 0 |
| `COUNT(*) ... USE INDEX (PRIMARY)` | 589.9ms | 35,797 | 354.7ms | 26,101 |

위 두 행은 측정 오차 범위에서 같습니다. `USE INDEX (PRIMARY)`는 디스크에서 읽은 page가 16.6배 많고 시간은 1.8배 깁니다. 차이가 가장 뚜렷한 값은 warm 실행의 `disk_reads`입니다. `idx_customer`(39MB)는 한 번 읽으면 buffer pool에 전부 남아 두 번째 실행부터 디스크를 읽지 않습니다. PRIMARY(560MB)는 buffer pool(256MB)에 다 들어가지 않아 실행할 때마다 26,000여 page를 다시 읽고, 그 과정에서 다른 쿼리가 쓰던 page를 밀어냅니다.

시간 차이가 page 차이보다 작은 이유는 두 경로의 실행 방식이 다르기 때문입니다. `idx_customer`로 셀 때는 `Handler_read_next`가 2,000,040으로, executor가 항목을 하나씩 요청합니다. `USE INDEX (PRIMARY)`일 때는 `Handler_read_next`가 40이고, InnoDB가 내부에서 clustered index를 `innodb_parallel_read_threads`(기본값 4)개의 thread로 나눠 읽습니다. 이 병렬 읽기가 clustered index에만 적용된다는 것은 MySQL 문서의 설명이고, handler 호출 수의 차이는 이 실습의 관측입니다.

### 3. 다른 쿼리의 hint가 COUNT 쿼리에 따라온 경우 측정

고객 4242의 주문 수를 세는 쿼리를 hint 없이 실행한 뒤, 목록 쿼리(`ORDER BY created_at`)에 쓰던 `USE INDEX (idx_created_at)`가 붙은 형태로 다시 실행합니다.

```bash
./measure.sh --cold "SELECT COUNT(*) FROM orders WHERE customer_id = 4242"
./measure.sh --cold "SELECT COUNT(*) FROM orders USE INDEX (idx_created_at) WHERE customer_id = 4242"
```

두 실행의 측정 표와 handler 수입니다. 결과는 둘 다 20입니다.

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

hint가 없으면 `idx_customer`에서 `customer_id = 4242`의 항목 20개를 세고 끝납니다. hint가 붙으면 후보가 `idx_created_at` 하나로 줄어드는데, 이 인덱스에는 `customer_id`가 없어 조건을 처리할 수 없습니다. 남은 선택은 풀 스캔이고, `Handler_read_rnd_next: 2000001`이 테이블의 모든 행을 읽었다는 표시입니다. `EXPLAIN`으로 보면 `type: ALL`, `possible_keys: NULL`입니다.

같은 결과에 시간은 430배, 디스크 page는 8,900배 늘었습니다. warm 상태에서는 0.4ms 대 788.5ms로 차이가 더 벌어집니다. `USE INDEX`는 지정한 인덱스가 쿼리에 맞는지 검사하지 않고, 오류나 경고도 내지 않습니다.

### 4. buffer pool 상태에 따라 실행 계획이 바뀌는 현상 확인

`status`와 `created_at` 두 조건이 있는 `COUNT(*)`를 재시작 직후에 실행합니다. 두 컬럼을 모두 가진 `idx_status_created`가 covering index 후보입니다.

```bash
docker compose restart mysql && docker compose up -d --wait

docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00';" 2>/dev/null

./measure.sh "SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"
```

```text
type: range | key: idx_status_created | rows: 957269 | Using where; Using index

| elapsed_ms | page_requests | disk_reads |
|      425.4 |          3369 |       1297 |
| Handler_read_next | 903197 |
```

Optimizer는 `idx_status_created`를 골랐고, 903,193건을 425.4ms에 셌습니다. 이제 테이블 풀 스캔을 한 번 실행해 buffer pool을 PRIMARY page로 채운 뒤, 같은 `EXPLAIN`과 측정을 반복합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
SELECT SUM(amount) FROM orders USE INDEX ();
EXPLAIN SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00';" 2>/dev/null

./measure.sh "SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"
```

```text
type: ref | key: idx_status | rows: 957269 | Using where

| elapsed_ms | page_requests | disk_reads |
|     3607.5 |       6426563 |      28748 |
| Handler_read_next | 1599000 |
```

데이터와 통계는 그대로인데 `key`가 `idx_status`로 바뀌었습니다. `Extra`에서 `Using index`가 사라졌으므로 covering이 아닙니다. `idx_status`에는 `created_at`이 없어, `status = 'paid'`인 1,599,000행마다 PRIMARY를 조회해 날짜를 확인합니다. `page_requests`가 642만 회이고 시간은 3,607.5ms로 8.5배 늘었습니다.

계획이 바뀐 원인은 buffer pool의 내용으로 해석합니다. MySQL의 cost model은 page를 메모리에서 읽는 비용(`memory_block_read_cost`)과 디스크에서 읽는 비용(`io_block_read_cost`)을 다르게 두고, 인덱스의 page가 메모리에 얼마나 올라와 있는지를 추정해 비용에 반영합니다. `optimizer_trace`의 `in_memory` 필드가 이 비율입니다([시나리오 2의 6단계](./2-use-index-hint.md#6-optimizer_trace로-계획이-바뀌는-단계-확인)). PRIMARY page가 buffer pool에 올라오자 PRIMARY를 조회하는 계획의 추정 비용이 내려간 것으로 보입니다. 재시작과 풀 스캔만으로 계획이 양쪽으로 바뀌는 것까지는 이 실습에서 재현했고, cost model 내부의 어느 항이 역전을 만들었는지는 확인이 필요합니다.

### 5. USE INDEX로 실행 계획 고정

4단계의 느린 상태에서 `USE INDEX (idx_status_created)`를 붙여 두 번 측정합니다.

```bash
./measure.sh "SELECT COUNT(*) FROM orders USE INDEX (idx_status_created)
WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"
```

```text
| elapsed_ms | page_requests | disk_reads |
|      324.2 |          2508 |        478 |
| Handler_read_next | 903193 |
```

`Handler_read_next`가 결과 행 수와 같은 903,193입니다. 조건에 맞는 항목만 읽었고 PRIMARY는 읽지 않았습니다. 324.2ms로 4단계의 3,607.5ms보다 11배 빠르고, 한 번 더 실행하면 `disk_reads`가 0이 되며 268.2ms가 나옵니다.

| 상태 | optimizer의 선택 | 실행 시간 |
| --- | --- | --- |
| 재시작 직후, hint 없음 | `idx_status_created` (covering) | 425.4ms |
| buffer pool에 PRIMARY가 올라온 뒤, hint 없음 | `idx_status` (PRIMARY 조회 160만 회) | 3,607.5ms |
| 같은 상태, `USE INDEX (idx_status_created)` | `idx_status_created` (covering) | 324.2ms |

buffer pool에 무엇이 올라와 있는지는 `information_schema.innodb_buffer_page`로 확인할 수 있습니다. 이 뷰를 조회하면 buffer pool 전체를 훑으므로 운영 DB에서는 부하를 줍니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
SELECT index_name, COUNT(*) AS pages_in_buffer_pool
FROM information_schema.innodb_buffer_page
WHERE table_name = '\`shop\`.\`orders\`' GROUP BY index_name;" 2>/dev/null
```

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

page 수는 직전에 실행한 쿼리에 따라 달라집니다.

## 부록. 실무에서 얻는 것

`COUNT(*)`와 `USE INDEX`를 함께 쓴 쿼리를 만나면 `WHERE`가 있는지부터 봅니다. `WHERE`가 없으면 그 hint는 optimizer의 선택과 같거나 더 나쁩니다. 이 실습에서 같은 선택을 다시 적은 hint는 수치를 바꾸지 못했고, PRIMARY를 지정한 hint는 실행마다 26,000 page를 디스크에서 다시 읽게 만들었습니다.

`WHERE`가 있으면 hint가 가리키는 인덱스에 `WHERE`의 컬럼이 모두 들어 있는지 확인합니다. 하나도 없으면 풀 스캔이 되고(3단계), 일부만 있으면 행마다 PRIMARY를 조회합니다(4단계의 `idx_status`). 모두 들어 있을 때만 covering index로 셉니다. `EXPLAIN`의 `Extra`에 `Using index`가 있는지가 이 구분의 기준입니다.

hint로 계획을 고정하는 일은 계획이 흔들리는 것을 실측으로 확인한 뒤의 선택지입니다. 4단계의 문제는 더 근본적으로는 `idx_status`와 `idx_status_created`가 함께 있어 optimizer에게 나쁜 후보가 남아 있다는 데 있습니다. `idx_status_created`의 앞 컬럼이 `status`이므로 `idx_status`가 하던 일을 대신할 수 있고, 4단계의 느린 상태에서 `ALTER TABLE orders DROP INDEX idx_status`를 실행하고 같은 쿼리를 hint 없이 측정하면 optimizer가 `idx_status_created`를 골라 406.2ms가 나옵니다. hint로 계획을 고정할지, 겹치는 인덱스를 정리할지는 `idx_status`에 의존하는 다른 쿼리가 있는지에 따라 달라집니다.

페이지네이션 코드에서 목록 쿼리와 `COUNT(*)` 쿼리가 `FROM` 절 문자열을 공유한다면, hint는 두 쿼리 각각에 대해 `EXPLAIN`으로 확인해야 합니다. 3단계의 0.4ms 대 788.5ms는 hint 한 줄이 만든 차이이고, MySQL은 이 상황에 경고를 내지 않습니다.

## 참고 문서

1. [MySQL 8.4 Reference Manual: Aggregate Function Descriptions, COUNT()](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html#function_count)
2. [MySQL 8.4 Reference Manual: Index Hints](https://dev.mysql.com/doc/refman/8.4/en/index-hints.html)
3. [MySQL 8.4 Reference Manual: innodb_parallel_read_threads](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_parallel_read_threads)
4. [MySQL 8.4 Reference Manual: The Optimizer Cost Model](https://dev.mysql.com/doc/refman/8.4/en/cost-model.html)
5. [MySQL 8.4 Reference Manual: The INFORMATION_SCHEMA INNODB_BUFFER_PAGE Table](https://dev.mysql.com/doc/refman/8.4/en/information-schema-innodb-buffer-page-table.html)
