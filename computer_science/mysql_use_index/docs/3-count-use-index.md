# 3. COUNT(*)와 USE INDEX

**목차**

- [이 시나리오의 목표](#이-시나리오의-목표)
- [결론: COUNT(*)에 USE INDEX를 붙여 얻는 것은 거의 없다](#결론-count에-use-index를-붙여-얻는-것은-거의-없다)
  - [고객 번호는 어느 인덱스에 있을까?](#고객-번호는-어느-인덱스에-있을까)
  - [같은 주문 20건을 세는데 왜 200만 행을 읽을까?](#같은-주문-20건을-세는데-왜-200만-행을-읽을까)
- [COUNT(*)는 인덱스 하나를 끝까지 순회한다](#count는-인덱스-하나를-끝까지-순회한다)
- [큰 테이블의 행 수를 얻는 방법 비교](#큰-테이블의-행-수를-얻는-방법-비교)
- [실행 경로 분기](#실행-경로-분기)
- [실습](#실습)
  - [1. WHERE 없는 COUNT(*)의 hint별 실행 계획 비교](#1-where-없는-count의-hint별-실행-계획-비교)
  - [2. hint별 cold와 warm 측정](#2-hint별-cold와-warm-측정)
  - [3. 다른 쿼리의 hint가 COUNT 쿼리에 따라온 경우 측정](#3-다른-쿼리의-hint가-count-쿼리에-따라온-경우-측정)
- [부록 A. 실무 적용 기준](#부록-a-실무-적용-기준)
- [부록 B. 실행 계획이 흔들릴 때 hint로 고정하는 경우](#부록-b-실행-계획이-흔들릴-때-hint로-고정하는-경우)
- [참고 문서](#참고-문서)

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | `SELECT COUNT(*)`에 index hint를 붙였을 때의 실행 계획과 비용 |
| 사용 도구 | `EXPLAIN`, [`measure.sh`](../measure.sh) |
| 입력 | `orders` 200만 행, PRIMARY 560MB, Secondary Index 4개(39~54MB), buffer pool 256MB |
| 작업 | 1. `WHERE` 없는 `COUNT(*)`의 hint별 계획 비교, 2. hint별 측정, 3. 다른 쿼리의 hint가 따라온 경우 측정 |
| 달성할 것 | `COUNT(*)`에 붙인 `USE INDEX`가 결과는 바꾸지 않고 순회하는 인덱스만 바꾼다는 점, 그리고 그 hint로 얻는 것은 거의 없고 잃는 것은 크다는 점을 수치로 확인 |

## 결론: COUNT(*)에 USE INDEX를 붙여 얻는 것은 거의 없다

전체 주문 수를 셀 때는 MySQL이 이미 가장 작은 인덱스를 골랐습니다. 같은 인덱스를 힌트로 지정해도 읽을 페이지 수는 줄지 않았습니다.

### 고객 번호는 어느 인덱스에 있을까?

고객 4242번의 주문 수를 세려면 먼저 어느 인덱스에서 고객 번호(`customer_id`)를 확인할 수 있는지 알아야 합니다. [실습 초기화 SQL](../db/init.sql)은 `orders` 테이블을 만들 때 `PRIMARY KEY (id)`로 주문 번호를 기본 키로 지정합니다. 그다음 아래 두 Secondary Index를 만듭니다. 이미 실습 환경을 준비했다면 이 구문은 다시 실행할 필요가 없습니다.

```sql
CREATE INDEX idx_customer ON orders (customer_id);
CREATE INDEX idx_created_at ON orders (created_at);
```

`CREATE INDEX` 뒤는 인덱스 이름이고, `orders` 뒤 괄호 안은 정렬 기준이 되는 열입니다. 실습 DB에서 다음 SQL을 실행하면 세 인덱스의 이름(`Key_name`)과 정의에 지정한 열(`Column_name`)을 확인할 수 있습니다.

```sql
SHOW INDEX FROM shop.orders
WHERE Key_name IN ('PRIMARY', 'idx_customer', 'idx_created_at');
```

| Key_name | Column_name | 리프 페이지에 담긴 주문 정보 |
| --- | --- | --- |
| `PRIMARY` | `id` | 주문 한 건의 여섯 열 전체 |
| `idx_customer` | `customer_id` | 고객 번호와 주문 번호 |
| `idx_created_at` | `created_at` | 주문 시각과 주문 번호 |

**Secondary Index를 만들 때 쓰지 않은 주문 번호(`id`)는 왜 들어 있을까요?** InnoDB는 Secondary Index에서 찾은 주문의 나머지 열도 조회할 수 있도록 기본 키를 함께 저장합니다. 예를 들어 아래 두 Secondary Index에서 주문 번호 `76639`를 얻으면 `PRIMARY`에서 해당 주문의 금액을 찾을 수 있습니다.

![주문 76639의 인덱스별 리프 항목. idx_customer에는 고객 번호 4242가 있고 idx_created_at에는 주문 시각과 주문 번호만 있다.](../imgs/count-index-fields.png)

### 같은 주문 20건을 세는데 왜 200만 행을 읽을까?

아래 두 쿼리는 모두 주문 수로 20을 반환합니다.

```sql
SELECT COUNT(*) FROM orders
WHERE customer_id = 4242;

SELECT COUNT(*) FROM orders USE INDEX (idx_created_at)
WHERE customer_id = 4242;
```

![힌트가 없으면 고객 번호 4242 구간만 센다. 주문 시각 인덱스로 후보를 제한하면 PRIMARY의 200만 행을 모두 검사한다.](../imgs/count-scan-paths.png)

첫 번째 쿼리에서 MySQL은 고객 번호(`customer_id`) 순으로 정렬된 `idx_customer`를 사용합니다. 4242번 고객의 주문이 한곳에 모여 있어 첫 항목을 찾은 뒤 고객 번호가 바뀔 때까지만 세면 됩니다.

두 번째 쿼리의 `USE INDEX (idx_created_at)`는 주문 시각 인덱스만 후보로 남깁니다. **고객 번호로 바로 찾아갈 수 있는 `idx_customer`가 후보에서 빠집니다.** 남은 인덱스에는 주문 시각과 주문 번호만 있어 어느 고객의 주문인지 알 수 없습니다.

이 힌트를 써도 MySQL은 테이블 전체를 읽을 수 있습니다. InnoDB에서 테이블의 모든 행은 기본 키 인덱스(`PRIMARY`)의 리프 페이지에 저장됩니다. 여기서는 주문 번호 순으로 서로 다른 고객의 주문이 섞여 있어 마지막 행까지 확인해야 정확한 수를 알 수 있습니다. 그래서 MySQL은 주문 200만 건을 처음부터 끝까지 읽으며 각 행의 고객 번호가 4242인지 확인했습니다. 이렇게 테이블 전체를 훑는 방식을 **풀 스캔**이라고 합니다.

아래 표의 마지막 행을 보면 같은 주문 20건을 세는 데 디스크에서 읽어 온 페이지가 4장에서 35,747장으로 늘었습니다.

| 경우 | hint 없음 | hint 있음 | 결과 |
| --- | --- | --- | --- |
| `WHERE` 없음, 가장 작은 인덱스를 다시 지정 | 320.8ms, 2,160 page | 332.2ms, 2,160 page | 효과 없음 |
| `WHERE` 없음, `USE INDEX (PRIMARY)` | 320.8ms, 2,160 page | 589.9ms, 35,797 page | 1.8배 느림 |
| `WHERE customer_id = 4242`에 다른 쿼리의 hint가 복사됨 | 2.2ms, 4 page | 949.2ms, 35,747 page | 430배 느림 |

hint가 의미를 가지는 경우는 하나뿐입니다. `WHERE`가 붙어 covering index와 그렇지 않은 인덱스가 함께 후보에 있고, optimizer가 실행 시점에 따라 느린 쪽을 고르는 것을 실측으로 확인했을 때입니다. 이 경우는 buffer pool 상태에 따라 재현 여부가 달라지므로 [부록 B](#부록-b-실행-계획이-흔들릴-때-hint로-고정하는-경우)에 따로 정리했습니다.

## COUNT(*)는 인덱스 하나를 끝까지 순회한다

InnoDB는 전체 행 수를 별도 카운터로 저장하지 않습니다. 동시에 실행 중인 트랜잭션마다 보이는 데이터 스냅샷이 다를 수 있어(MVCC), 같은 순간에도 트랜잭션마다 유효한 행 수가 다르기 때문입니다. 그래서 `COUNT(*)`는 실행할 때마다 인덱스 하나를 골라 leaf page를 끝까지 읽으며 행을 셉니다.

이 실습에서는 [주문 한 건마다 각 Secondary Index에 항목이 하나씩](./1-feature-map.md#주문-한-건은-각-인덱스에-어떻게-기록될까) 들어갑니다. 따라서 `WHERE` 조건 없이 전체 주문을 셀 때는 `PRIMARY`에서 주문 행을 세어도, `idx_customer`에서 항목을 세어도 결과는 200만 건입니다. PRIMARY는 행 전체를 담아 35,840 page이고 Secondary Index는 2,468~3,431 page입니다. MySQL 공식 문서에 따르면 hint로 다른 인덱스를 지정하지 않는 한 InnoDB는 가장 작은 Secondary Index를 순회합니다.

여기서 인덱스를 고른다는 것은 어느 B+Tree의 리프 페이지들을 처음부터 끝까지 읽을지 정한다는 뜻입니다. 항목이 작은 인덱스를 고르면 같은 200만 건을 더 적은 페이지에서 셀 수 있습니다.

이 시나리오는 `COUNT(*)`만 다루고 `COUNT(column)`, `COUNT(DISTINCT ...)`, `GROUP BY` 집계, 동시 호출 부하는 다루지 않습니다. 호출 부하는 [COUNT 쿼리 호출 수와 DB·API 부하 핸즈온](../../count_query_load/README.md)에서 PostgreSQL로 다룹니다.

## 큰 테이블의 행 수를 얻는 방법 비교

hint로 `COUNT(*)`를 빠르게 만들 수 없다면, 건수가 자주 필요한 화면에서는 방식 자체를 바꾸는 편이 효과적입니다.

| 방법 | 정확도 | 비용 | 적합한 상황 |
| --- | --- | --- | --- |
| `SELECT COUNT(*)` | 정확 | 인덱스 하나를 끝까지 순회 | 정확한 건수가 필수일 때. hint 없이 두면 가장 작은 Secondary Index를 읽음 |
| `information_schema.TABLES.TABLE_ROWS` | 추정치 (이 실습에서 1,914,538, 실제 2,000,000) | 통계 메타데이터만 조회 | "약 N건"처럼 오차를 허용할 때 |
| 카운터 테이블 | 정확 | 쓰기 트랜잭션마다 카운터 갱신 | 조회가 매우 잦고 쓰기 경합을 감당할 수 있을 때 ([카운터 테이블 시나리오](../../count_query_load/docs/3-counter-table.md) 참고) |

## 실행 경로 분기

`COUNT(*)`가 `WHERE` 조건과 hint에 따라 서로 다른 B+Tree를 읽는 분기는 다음과 같습니다.

```mermaid
flowchart TD
  Q["SELECT COUNT(*) FROM orders ..."] --> W{"WHERE가 있는가?"}
  W -- "없음" --> H1{"index hint"}
  H1 -- "없음 또는 USE INDEX (idx_customer)" --> S1["가장 작은 idx_customer 전체를 읽음<br/>2,160 page"]
  H1 -- "USE INDEX (PRIMARY)" --> S2["PRIMARY 전체를 읽음<br/>35,797 page"]
  W -- "있음" --> H2{"hint로 남은 인덱스가<br/>조건 컬럼을 가지는가?"}
  H2 -- "가짐, covering" --> S3["인덱스의 조건 범위만 읽음"]
  H2 -- "일부만 가짐" --> S4["인덱스 범위 + 행마다 PRIMARY 조회"]
  H2 -- "갖지 않음" --> S5["PRIMARY 풀 스캔"]
```

## 실습

[실습 환경 준비](./setup.md)에 따라 컨테이너를 띄운 상태에서 workspace 루트에서 실행합니다. 이 시나리오는 읽기 쿼리만 실행합니다.

### 1. WHERE 없는 COUNT(*)의 hint별 실행 계획 비교

hint 없음, 가장 작은 인덱스(`idx_customer`) 지정, `PRIMARY` 지정의 세 계획을 나란히 확인합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT COUNT(*) FROM orders;
EXPLAIN SELECT COUNT(*) FROM orders USE INDEX (idx_customer);
EXPLAIN SELECT COUNT(*) FROM orders USE INDEX (PRIMARY);" 2>/dev/null
```

세 `EXPLAIN`에서 핵심 컬럼만 정리하면 다음과 같습니다.

```text
hint 없음                 | type: index | key: idx_customer | rows: 1914538 | Using index
USE INDEX (idx_customer)  | type: index | key: idx_customer | rows: 1914538 | Using index
USE INDEX (PRIMARY)       | type: index | key: PRIMARY      | rows: 1914538 | Using index
```

hint가 없을 때 optimizer는 5개 인덱스 중 가장 작은 `idx_customer`를 골랐습니다. `USE INDEX (idx_customer)`는 이미 고른 계획을 다시 적은 것에 불과합니다.

### 2. hint별 cold와 warm 측정

세 쿼리를 각각 buffer pool이 빈 상태(`--cold`)에서 한 번, 이어서 캐시가 채워진 상태(warm)에서 한 번 측정합니다. 아래는 첫 번째 쿼리의 예시이며, 나머지 두 쿼리도 같은 방식으로 측정합니다.

```bash
./measure.sh --cold "SELECT COUNT(*) FROM orders"
./measure.sh "SELECT COUNT(*) FROM orders"
```

세 쿼리의 측정 결과는 다음과 같습니다.

| 쿼리 | cold 시간 | cold `disk_reads` | warm 시간 | warm `disk_reads` |
| --- | --- | --- | --- | --- |
| `COUNT(*)` | 320.8ms | 2,160 | 194.2ms | 0 |
| `COUNT(*) ... USE INDEX (idx_customer)` | 332.2ms | 2,160 | 189.0ms | 0 |
| `COUNT(*) ... USE INDEX (PRIMARY)` | 589.9ms | 35,797 | 354.7ms | 26,101 |

위 표의 첫 두 행은 측정 오차 범위 내에서 사실상 같습니다. 반면 `USE INDEX (PRIMARY)`는 디스크 page를 16.6배 더 읽습니다. 더 큰 문제는 warm 실행입니다. `idx_customer`(39MB)는 한 번 읽으면 buffer pool에 전부 남아 두 번째부터 디스크를 읽지 않지만, PRIMARY(560MB)는 buffer pool에 다 들어가지 않아 실행할 때마다 26,000여 page를 다시 읽고, 그 과정에서 다른 쿼리가 쓰던 page까지 캐시에서 밀어냅니다.

page 수 차이(16.6배)에 비해 시간 차이(1.8배)가 작은 것은 PRIMARY를 셀 때만 InnoDB가 내부에서 여러 스레드(`innodb_parallel_read_threads`, 기본값 4)로 병렬 순회하기 때문입니다. `USE INDEX (PRIMARY)`일 때 `Handler_read_next`가 40에 그친 것이 그 흔적입니다.

### 3. 다른 쿼리의 hint가 COUNT 쿼리에 따라온 경우 측정

페이지네이션 코드에서는 목록 조회 쿼리와 전체 건수 쿼리가 같은 `FROM` 절 문자열을 공유하는 경우가 많습니다. 그러면 목록 정렬을 위해 붙인 `USE INDEX`가 `COUNT(*)` 쿼리에도 그대로 따라옵니다. 특정 고객(`customer_id = 4242`)의 주문 수를 세는 쿼리에 목록 조회용 `USE INDEX (idx_created_at)`가 붙은 상황을 재현합니다.

```bash
./measure.sh --cold "SELECT COUNT(*) FROM orders WHERE customer_id = 4242"
./measure.sh --cold "SELECT COUNT(*) FROM orders USE INDEX (idx_created_at) WHERE customer_id = 4242"
```

두 실행의 측정 결과입니다. 두 쿼리 모두 20건을 반환합니다.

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

hint가 없으면 optimizer는 `idx_customer`로 20개 항목만 읽고 끝납니다. hint가 붙으면 후보가 `idx_created_at` 하나로 줄어드는데, 이 인덱스에는 `customer_id`가 없어 조건을 처리할 수 없으므로 남은 선택은 PRIMARY 풀 스캔뿐입니다(`Handler_read_rnd_next: 2000001`). 같은 20건을 얻는 데 시간은 430배, 디스크 page는 8,900배 늘었고, warm 상태에서도 0.4ms 대 788.5ms로 큰 차이가 납니다. 이처럼 힌트로 지정한 인덱스가 조건에 맞지 않아도 쿼리는 정상적으로 실행됩니다.

## 부록 A. 실무 적용 기준

코드에서 `COUNT(*)`와 `USE INDEX`가 함께 쓰인 쿼리를 발견하면 먼저 **`WHERE` 절이 있는지** 확인합니다. `WHERE`가 없다면 그 hint는 optimizer의 기본 선택과 같거나 더 큰 트리를 읽게 만들 뿐이므로 지워도 됩니다.

`WHERE`가 있다면 **hint가 지정한 인덱스에 `WHERE`의 컬럼이 모두 들어 있는지** 확인합니다. 하나도 없으면 3단계처럼 풀 스캔이 되고, 일부만 있으면 나머지 조건을 확인하려고 행마다 PRIMARY를 조회합니다. 모두 들어 있을 때만 covering index로 빠르게 셀 수 있고, `EXPLAIN`의 `Extra`에 `Using index`가 표시되는지가 판별 기준입니다. 목록 조회 쿼리에 hint를 추가할 때는 같은 `FROM` 절을 쓰는 건수 쿼리도 함께 `EXPLAIN`으로 확인합니다.

## 부록 B. 실행 계획이 흔들릴 때 hint로 고정하는 경우

이 부록의 현상은 buffer pool 상태에 따라 실행 계획이 바뀌는 것이라, 장비나 buffer pool 크기가 다르면 재현되지 않을 수 있습니다. 각 단계의 `EXPLAIN`에서 `key`가 아래 설명대로 바뀌지 않으면 이 부록은 건너뛰어도 됩니다.

`status`와 `created_at` 두 조건을 거는 `COUNT(*)`는 두 컬럼을 모두 가진 `idx_status_created`가 covering index 후보이고, `status`만 가진 `idx_status`도 후보입니다. MySQL을 재시작한 직후 계획과 성능을 확인합니다.

```bash
docker compose restart mysql && docker compose up -d --wait

docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00';" 2>/dev/null

./measure.sh "SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"
```

재시작 직후에는 `key: idx_status_created`(`Using index`)가 선택되고 425.4ms가 걸립니다. 이어서 `USE INDEX ()`로 PRIMARY 풀 스캔을 한 번 실행해 buffer pool을 PRIMARY page로 채운 뒤 같은 확인을 반복합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
SELECT SUM(amount) FROM orders USE INDEX ();
EXPLAIN SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00';" 2>/dev/null

./measure.sh "SELECT COUNT(*) FROM orders WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"

./measure.sh "SELECT COUNT(*) FROM orders USE INDEX (idx_status_created)
WHERE status = 'paid' AND created_at >= '2026-06-01 00:00:00'"
```

이 실습 환경에서 측정한 세 상태의 결과입니다.

| 상태 | optimizer의 선택 | 실행 시간 | `page_requests` |
| --- | --- | --- | --- |
| 재시작 직후, hint 없음 | `idx_status_created` (covering) | 425.4ms | 3,369 |
| PRIMARY 풀 스캔 직후, hint 없음 | `idx_status` (행마다 PRIMARY 조회 160만 회) | 3,607.5ms | 6,426,563 |
| 같은 상태, `USE INDEX (idx_status_created)` | `idx_status_created` (covering) | 324.2ms | 2,508 |

데이터와 통계가 그대로인데도 직전에 실행한 쿼리에 따라 계획이 바뀌었고, hint는 실행 계획을 고정해 11배의 성능 차이를 없앴습니다. MySQL의 cost model은 메모리에 있는 page와 디스크의 page에 다른 읽기 비용을 매기므로, PRIMARY page가 buffer pool에 많이 올라오자 PRIMARY를 조회하는 계획의 추정 비용이 내려간 것으로 해석했습니다. 다만 cost model의 어느 항목이 비용 역전을 일으켰는지까지는 확인하지 않았습니다.

hint보다 근본적인 해결은 중복 인덱스 정리입니다. `(status, created_at)` 복합 인덱스는 `status`만으로 검색하는 쿼리도 처리할 수 있으므로 `idx_status`를 대체할 수 있고, 느린 상태에서 `ALTER TABLE orders DROP INDEX idx_status`를 실행하면 hint 없이도 `idx_status_created`가 선택되어 406.2ms로 실행됩니다. hint로 고정할지 인덱스를 정리할지는 `idx_status`에 의존하는 다른 쿼리가 있는지에 따라 판단합니다.

## 참고 문서

1. [MySQL 8.4 Reference Manual: Aggregate Function Descriptions, COUNT()](https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html#function_count)
2. [MySQL 8.4 Reference Manual: Index Hints](https://dev.mysql.com/doc/refman/8.4/en/index-hints.html)
3. [MySQL 8.4 Reference Manual: innodb_parallel_read_threads](https://dev.mysql.com/doc/refman/8.4/en/innodb-parameters.html#sysvar_innodb_parallel_read_threads)
4. [MySQL 8.4 Reference Manual: The Optimizer Cost Model](https://dev.mysql.com/doc/refman/8.4/en/cost-model.html)
