# 2. USE INDEX의 동작 원리와 실행 계획 개선

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | MySQL index hint(`USE INDEX`, `FORCE INDEX`) |
| 사용 도구 | `EXPLAIN`, `EXPLAIN ANALYZE`, [`measure.sh`](../measure.sh) |
| 입력 | `orders` 200만 행, `idx_created_at`, PRIMARY 560MB, buffer pool 256MB |
| 작업 | 1. hint 없는 실행 계획 확인, 2. 실제 읽은 행과 page 측정, 3. `USE INDEX` 적용과 측정, 4. `USE INDEX`와 `FORCE INDEX` 비교, 5. hint 없이 고치는 방법 확인, 6. `optimizer_trace`로 계획이 바뀌는 단계 확인 |
| 달성할 것 | optimizer의 추정이 어긋나는 조건을 수치로 설명하고, hint가 유리한 경우와 불리한 경우를 구분하는 판단 근거 확보 |

## USE INDEX는 인덱스를 강제하지 않고 후보 목록을 제한한다

`USE INDEX (idx)`는 `FROM` 절의 테이블 이름 바로 뒤에 붙는 MySQL 고유 문법입니다. 이 문법은 optimizer에게 "이 테이블에서 행을 찾을 때 나열한 인덱스만 후보 목록에 넣으라"고 지시합니다. 중요한 점은 `USE INDEX`가 해당 인덱스의 사용을 강제하지 않는다는 것입니다. 비용을 계산하고 최종 실행 계획을 결정하는 주체는 여전히 optimizer이며, 후보로 남긴 인덱스를 쓰는 비용이 테이블 풀 스캔(PRIMARY 전체 순차 스캔)보다 비싸다고 판단되면 optimizer는 지정한 인덱스를 쓰지 않고 풀 스캔을 선택합니다.

index hint는 크게 세 가지 형태로 나뉘며, 차이는 optimizer에게 남기는 선택 재량의 범위입니다.

| hint | optimizer가 받는 지시 | 풀 스캔 선택 가능 여부 |
| --- | --- | --- |
| `USE INDEX (a, b)` | 나열한 인덱스만 후보로 삼는다 | 가능. 인덱스 비용이 더 크다고 판단하면 풀 스캔을 선택함 |
| `FORCE INDEX (a)` | `USE INDEX`와 같되, 풀 스캔 비용을 매우 높게 가정한다 | 지정한 인덱스로 행을 찾을 방법이 전혀 없을 때만 가능 |
| `IGNORE INDEX (a)` | 나열한 인덱스를 후보 목록에서 제외한다 | 가능 |
| `USE INDEX ()` | 어떤 인덱스도 후보로 쓰지 않는다 | 풀 스캔만 남음 |

이 시나리오는 단일 테이블 쿼리의 인덱스 선택에 집중합니다. JOIN 순서를 제어하는 hint나 `FOR JOIN`, `FOR ORDER BY`, `FOR GROUP BY`처럼 적용 범위를 세부 지정하는 문법은 다루지 않습니다.

### 주요 용어

이 시나리오에서 반복해서 등장하는 MySQL 용어입니다.

| 용어 | 의미 | 이 실습의 예 |
| --- | --- | --- |
| index hint | `FROM` 절의 테이블 뒤에 붙여 optimizer의 인덱스 후보 목록을 조정하는 문법 | `FROM orders USE INDEX (idx_created_at)` |
| optimizer hint | `/*+ ... */` 주석 형태의 hint. MySQL 8.0.20부터 index hint를 대체하는 `INDEX`, `JOIN_INDEX` 등을 제공 | `SELECT /*+ INDEX(orders idx_created_at) */ ...` |
| range scan | 인덱스에서 조건 범위의 시작 지점으로 내려간 뒤 끝까지 leaf page를 순차로 읽는 방식 (`EXPLAIN`의 `type: range`) | `created_at >= '2026-12-13'` 범위의 7,041항목 |
| index scan | 인덱스 전체를 정렬된 순서대로 읽는 방식 (`type: index`) | PRIMARY를 `id` 순서로 처음부터 읽음 |
| filesort | 인덱스의 정렬 순서를 활용할 수 없을 때, 읽어 들인 행을 메모리나 디스크에서 별도로 정렬하는 단계 (`Extra: Using filesort`) | 조건에 맞는 7,041행을 `id` 순으로 정렬 |
| `prefer_ordering_index` | `ORDER BY ... LIMIT` 쿼리에서 정렬 순서와 일치하는 인덱스를 우선 검토하는 `optimizer_switch` 플래그 (8.0.21 추가, 기본값 `on`) | PRIMARY 선택의 직접적인 원인 |

## 통계의 한계: 행의 개수는 알지만 물리적 위치는 모른다

이 실습에서 분석할 쿼리는 "12월 13일 이후 주문 중 `id`가 가장 작은 10건"을 조회합니다. 전날 주문을 `id` 순서로 끊어 처리하는 배치 작업의 첫 페이지 조회에 해당하는 패턴입니다.

Optimizer는 이 쿼리를 실행할 때 두 가지 전략을 비교합니다. 첫 번째 전략은 `idx_created_at`에서 조건에 맞는 범위(7,041건)를 모두 읽어 `id`로 정렬한 뒤 상위 10건을 반환하는 방식입니다. 두 번째 전략은 이미 `id` 순으로 정렬되어 있는 PRIMARY를 맨 앞(`id = 1`)부터 읽으면서 `created_at >= '2026-12-13'` 조건을 검사하고, 조건을 만족하는 행이 10건 모이면 즉시 종료하는 방식입니다. 두 번째 전략은 별도의 정렬(`filesort`)이 필요 없으므로, 조건에 맞는 행이 테이블 앞쪽에서 일찍 발견된다면 몇 page만 읽고 빠르게 끝납니다.

Optimizer는 인덱스 통계를 통해 조건에 맞는 행이 전체 200만 행 중 7,041건(약 0.35%)이라는 사실을 정확히 알고 있습니다. 문제는 그다음 가정에 있습니다. Optimizer는 이 7,041건이 테이블 전체에 균등하게 퍼져 있다고 가정합니다. 균등 분포를 가정하면 `10 ÷ (7,041 ÷ 1,914,538) ≈ 2,719`행만 앞에서부터 읽어도 조건에 맞는 10건을 찾을 수 있다는 계산이 나옵니다.

하지만 실제 데이터는 균등하게 퍼져 있지 않습니다. 주문이 생성될 때마다 `id`와 `created_at`이 함께 증가하므로, 12월 13일 이후의 주문은 PRIMARY의 맨 끝(`id = 1,992,960` 이후)에 몰려 있습니다. 결국 PRIMARY를 앞에서부터 읽으면 199만 행 이상을 불필요하게 읽고 버린 뒤에야 첫 번째 대상 행을 만나게 됩니다.

이 오차는 `ANALYZE TABLE`로 테이블 통계를 다시 수집해도 해결되지 않습니다. MySQL의 통계 정보에는 컬럼 간 상관관계나 "특정 조건에 해당하는 행이 PK 순서상 어느 구간에 몰려 있는가"에 대한 항목이 없기 때문입니다. `USE INDEX`는 optimizer가 통계만으로 알 수 없는 이러한 데이터 분포 정보를 개발자가 후보 제한 형태로 전달하는 수단입니다.

## hint 외의 대안 비교

같은 실행 계획 문제는 index hint 외에도 여러 방식으로 해결할 수 있습니다. 각 방법은 적용 범위와 유지보수 비용이 다릅니다.

| 방법 | 적용 범위 | 고려할 점 |
| --- | --- | --- |
| index hint (`USE INDEX`) | 쿼리 하나 | 인덱스 이름이 SQL에 하드코딩됨. 해당 인덱스를 삭제하거나 이름을 바꾸면 쿼리 실행 시 오류 발생 |
| optimizer hint (`/*+ INDEX(...) */`) | 쿼리 하나 | MySQL 8.0.20 이상에서 지원. 공식 문서는 기존 index hint가 향후 deprecated될 예정이므로 이 방식을 권장함 |
| `optimizer_switch='prefer_ordering_index=off'` | 세션 또는 서버 전체 | 정렬 인덱스 우선 전략이 실제로 유리했던 다른 쿼리의 실행 계획까지 함께 바뀜 |
| 쿼리 재작성 (`ORDER BY created_at, id`) | 쿼리 하나 | 정렬 기준이 달라지므로 기존 쿼리와 반환 결과가 동일하다는 데이터 전제를 먼저 검증해야 함 |

상황에 따라 최선의 선택은 달라집니다. SQL을 직접 수정할 수 있고 데이터 전제가 보장된다면, 인덱스 이름에 의존하지 않는 쿼리 재작성이 가장 유지보수하기 좋습니다. 반대로 ORM이 생성한 쿼리처럼 정렬 기준이나 구조를 바꾸기 어렵다면 hint가 현실적인 대안이 됩니다. 실습 5단계에서 이 대안들을 같은 쿼리에 직접 적용해 비교합니다.

## 실습 대상 컴포넌트

| 컴포넌트 | 역할 |
| --- | --- |
| `orders` PRIMARY | `id` 순서로 행 전체가 저장된 clustered index. 35,840 page(560MB) |
| `idx_created_at` | `(created_at, id)` 순서로 저장된 secondary index. 2,661 page(42MB) |
| Optimizer | 통계와 비용 모델을 바탕으로 두 실행 계획의 예상 비용을 비교해 하나를 선택 |
| `measure.sh` | 실행 시간, `Innodb_pages_read` 증가분, `Handler_read_*`를 함께 출력. 사용법은 [실습 환경 준비](./setup.md#measuresh-사용법) 참고 |

## 실행 경로 비교

같은 쿼리가 hint 유무에 따라 서로 다른 B+Tree를 탐색하는 흐름은 다음과 같습니다.

```mermaid
flowchart TD
  Q["WHERE created_at >= '2026-12-13'<br/>ORDER BY id LIMIT 10"] --> O{"Optimizer"}
  O -- "hint 없음: 정렬 없는 계획이<br/>더 싸다고 추정" --> A1["PRIMARY를 id 1부터 순서대로 읽음"]
  A1 --> A2["1,993,008행을 읽고 조건 검사"]
  A2 --> A3["10건 반환<br/>35,631 page, 1,152ms"]
  O -- "USE INDEX (idx_created_at):<br/>PRIMARY 순서 스캔이 후보에서 빠짐" --> B1["idx_created_at range scan<br/>7,041항목"]
  B1 --> B2["항목마다 PRIMARY 조회 (PK lookup)"]
  B2 --> B3["id로 filesort"]
  B3 --> B4["10건 반환<br/>165 page, 27ms"]
```

## 실습

[실습 환경 준비](./setup.md)에 따라 컨테이너를 띄운 상태에서 workspace 루트에서 실행합니다. 이 시나리오는 읽기 쿼리만 실행하므로 데이터를 변경하지 않습니다. 실행 시간과 `disk_reads`의 끝자리는 실행 환경에 따라 조금씩 달라질 수 있습니다.

### 1. hint 없는 쿼리의 실행 계획 확인

먼저 hint 없이 `EXPLAIN`을 실행해 optimizer가 어떤 인덱스를 고르고 몇 행을 읽을 것으로 추정하는지 확인합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;" 2>/dev/null
```

실행 계획 출력은 다음과 같습니다.

```text
+----+-------------+--------+------------+-------+----------------+---------+---------+------+------+----------+-------------+
| id | select_type | table  | partitions | type  | possible_keys  | key     | key_len | ref  | rows | filtered | Extra       |
+----+-------------+--------+------------+-------+----------------+---------+---------+------+------+----------+-------------+
|  1 | SIMPLE      | orders | NULL       | index | idx_created_at | PRIMARY | 8       | NULL | 2719 |     0.37 | Using where |
+----+-------------+--------+------------+-------+----------------+---------+---------+------+------+----------+-------------+
```

`possible_keys`에 `idx_created_at`이 후보로 잡혔음에도 최종 선택된 `key`는 `PRIMARY`입니다. `type: index`는 PRIMARY 인덱스를 처음부터 순서대로 읽겠다는 뜻이고, `rows: 2719`와 `filtered: 0.37`은 "2,719행을 읽으면 그중 0.37%인 10행이 조건에 맞을 것"이라는 추정입니다. `Extra`에 `Using filesort`가 없는 것이 바로 optimizer가 이 계획을 선택한 이유입니다.

### 2. 실제로 읽은 행과 page 측정

Optimizer의 추정(2,719행)이 실제와 얼마나 다른지 확인하기 위해, buffer pool을 비운 상태(`--cold`)에서 쿼리를 실행합니다.

```bash
./measure.sh --cold "SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10"
```

조회된 10행 아래에 출력되는 성능 측정 결과입니다.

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

`Handler_read_first: 1`은 PRIMARY의 맨 첫 행에서 탐색을 시작했다는 뜻이고, `Handler_read_next: 1993008`은 그 뒤로 다음 행을 약 199만 번 요청했다는 뜻입니다. Optimizer의 추정치(2,719행)보다 733배 많습니다. 결과의 첫 행이 `id = 1992960`이므로, `id` 1부터 1,992,959까지의 행은 조건에 맞지 않아 모두 읽고 버린 셈입니다. `disk_reads: 35631`은 16KB page 기준으로 약 557MB이며, PRIMARY의 leaf page 거의 전체에 해당합니다.

같은 명령을 `--cold` 없이 바로 다시 실행(warm)해도 `disk_reads`는 25,937이고 실행 시간은 1,011.7ms입니다. PRIMARY 크기(35,840 page)가 buffer pool 용량(256MB = 16,384 page)보다 크기 때문에, 뒤쪽 page를 읽는 동안 앞서 올려 둔 앞쪽 page가 캐시에서 밀려나기 때문입니다.

### 3. USE INDEX 적용 후 실행 계획과 측정

이제 `USE INDEX (idx_created_at)`를 붙여 후보를 `idx_created_at` 하나로 좁힌 뒤, 실행 계획과 실측 결과를 확인합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT id, customer_id, amount, created_at FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;" 2>/dev/null

./measure.sh --cold "SELECT id, customer_id, amount, created_at FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10"
```

`EXPLAIN` 결과와 `--cold` 측정 출력은 다음과 같습니다.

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

실행 계획이 `type: range`로 바뀌었고, `rows: 7041`은 실제 조건에 해당하는 행 수와 일치합니다. range scan의 추정치는 optimizer가 실제 B+Tree의 범위 양 끝을 직접 내려가 확인(index dive)하는 방식으로 계산하므로 정확도가 높습니다. `Extra`에 `Using filesort`가 추가되었지만, 정렬 대상이 7,041행이고 최종 필요한 행은 `LIMIT 10`뿐이므로 메모리 내 우선순위 큐 정렬로 빠르게 끝납니다(`Sort_rows: 10`).

hint 적용 전후의 지표를 나란히 비교하면 차이는 뚜렷합니다.

| 지표 | hint 없음 | `USE INDEX (idx_created_at)` | 개선 배율 |
| --- | --- | --- | --- |
| 실행 시간 (cold) | 1,152.3ms | 27.3ms | 42배 |
| 실행 시간 (warm) | 1,011.7ms | 15.8ms | 64배 |
| 디스크에서 읽은 page (cold) | 35,631 | 165 | 216배 |
| `Handler_read_next` | 1,993,008 | 7,081 | 281배 |

Optimizer가 피하려 했던 `filesort`는 이 쿼리에서 가장 저렴한 단계였습니다. 참고로 `Handler_read_key`(7,089)와 `Handler_read_next`(7,081)에서 7,041을 넘는 40여 회는 MySQL 재시작 직후 data dictionary를 읽는 초기 비용이며, warm 실행에서는 각각 7,044와 7,041로 측정됩니다.

### 4. USE INDEX와 FORCE INDEX의 차이 확인

반대로 index hint가 성능을 해치는 조건도 같은 테이블에서 검증합니다. 6월 1일 이후 주문의 금액 합계(`SUM(amount)`)를 구하는 쿼리는 전체 테이블의 절반 이상인 약 113만 행을 읽어야 합니다. hint 없음, `USE INDEX`, `FORCE INDEX` 세 가지 경우의 실행 계획을 한 번에 확인합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT SUM(amount) FROM orders WHERE created_at >= '2026-06-01 00:00:00';
EXPLAIN SELECT SUM(amount) FROM orders USE INDEX (idx_created_at) WHERE created_at >= '2026-06-01 00:00:00';
EXPLAIN SELECT SUM(amount) FROM orders FORCE INDEX (idx_created_at) WHERE created_at >= '2026-06-01 00:00:00';" 2>/dev/null
```

세 `EXPLAIN` 출력에서 핵심 컬럼(`type`, `key`, `rows`, `Extra`)만 정리하면 다음과 같습니다.

```text
hint 없음    | type: ALL   | key: NULL           | rows: 1914538 | Using where
USE INDEX    | type: ALL   | key: NULL           | rows: 1914538 | Using where
FORCE INDEX  | type: range | key: idx_created_at | rows:  957269 | Using index condition; Using MRR
```

`USE INDEX (idx_created_at)`를 명시했는데도 optimizer는 풀 스캔(`type: ALL`)을 선택했습니다. 후보 인덱스는 `idx_created_at` 하나로 줄어들었지만, `amount` 컬럼이 `idx_created_at`에 없어 113만 행마다 PRIMARY를 다시 조회해야 하므로 차라리 PRIMARY 전체를 순차 스캔하는 편이 싸다고 판단했기 때문입니다. 반면 `FORCE INDEX`는 풀 스캔 비용을 매우 높게 가정하므로 `idx_created_at` range scan을 강행합니다. (`Using MRR`은 PK lookup 전에 PK를 모아 정렬해 디스크 I/O 순서를 최적화하는 Multi-Range Read 기능입니다.)

세 쿼리를 각각 `./measure.sh --cold "<쿼리>"`로 측정한 결과입니다.

| 쿼리 | 실행 계획 | 실행 시간 | `page_requests` | `disk_reads` |
| --- | --- | --- | --- | --- |
| hint 없음 | 풀 스캔 | 972.8ms | 73,140 | 35,762 |
| `USE INDEX (idx_created_at)` | 풀 스캔 | 1,005.7ms | 73,140 | 35,762 |
| `FORCE INDEX (idx_created_at)` | range scan | 2,545.7ms | 3,595,275 | 21,590 |

`FORCE INDEX`는 디스크에서 읽은 page 수(`disk_reads`)가 오히려 더 적은데도 실행 시간은 2.6배 느립니다. `page_requests`가 359만 회로 49배 폭증했기 때문입니다. page가 메모리 캐시에 올라와 있더라도, 113만 행마다 PRIMARY B+Tree의 root부터 leaf까지 page 3개를 반복 탐색하면서 발생하는 메모리 접근과 내부 잠금(latch) 비용이 누적됩니다. 이 쿼리에서는 optimizer의 풀 스캔 판단이 옳았고, 인덱스를 강제한 쪽이 손해였습니다. `USE INDEX`가 `FORCE INDEX`보다 안전한 이유는, 명백히 비효율적인 인덱스 계획을 optimizer가 거부하고 풀 스캔으로 회피할 여지를 남겨 두기 때문입니다.

### 5. hint 없이 같은 결과를 얻는 방법 확인

1단계의 쿼리를 `USE INDEX` 대신 앞서 정리한 세 가지 대안으로 수정해 실행 계획을 확인합니다. 첫째는 optimizer hint(`/*+ INDEX(...) */`), 둘째는 `prefer_ordering_index` 플래그 비활성화, 셋째는 `ORDER BY`를 인덱스 순서에 맞춘 쿼리 재작성입니다.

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

세 대안의 `EXPLAIN` 핵심 결과입니다.

```text
optimizer hint               | type: range | key: idx_created_at | rows: 7041 | Using index condition; Using MRR; Using filesort
prefer_ordering_index=off    | type: range | key: idx_created_at | rows: 7041 | Using index condition; Using MRR; Using filesort
ORDER BY created_at, id      | type: range | key: idx_created_at | rows: 7041 | Using index condition
```

세 방법 모두 `idx_created_at` range scan을 선택합니다. 특히 `prefer_ordering_index=off` 설정만으로 계획이 바뀐다는 점은 1단계의 PRIMARY 선택이 바로 이 플래그의 동작에서 비롯되었음을 보여 줍니다. 여기서 `SET`은 현재 세션에만 적용되므로 다른 DB 연결에는 영향을 주지 않습니다.

세 번째 방법인 `ORDER BY created_at, id`에는 `Using filesort`가 사라졌습니다. InnoDB의 secondary index는 내부적으로 `(인덱스 컬럼, PK)` 즉 `(created_at, id)` 순서로 이미 정렬되어 있으므로, 범위의 맨 앞 10개 항목만 읽고 곧바로 종료할 수 있기 때문입니다. 이 쿼리를 `--cold` 조건으로 측정합니다.

```bash
./measure.sh --cold "SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY created_at, id LIMIT 10"
```

실측 결과는 다음과 같습니다.

```text
+------------+---------------+------------+
| elapsed_ms | page_requests | disk_reads |
+------------+---------------+------------+
|        6.3 |          2976 |         27 |
+------------+---------------+------------+
```

6.3ms로, `USE INDEX`를 붙였을 때의 27.3ms보다도 4배 이상 빠릅니다. 다만 이 재작성은 정렬 기준을 `id`에서 `(created_at, id)`로 변경합니다. 실습 데이터에서는 `created_at`과 `id`가 항상 같은 순서로 증가해 반환된 10행이 동일했지만, 실제 서비스에서 생성 시각과 `id` 순서가 어긋날 수 있는 테이블이라면 다른 결과가 반환됩니다. 결과의 동등성은 SQL 문법이 아니라 데이터 특성이 보장하므로, 실무에 적용하기 전에 그 전제를 반드시 확인해야 합니다.

### 6. optimizer_trace로 계획이 바뀌는 단계 확인

Optimizer가 정확히 어느 단계에서 `idx_created_at` 대신 PRIMARY를 선택했는지는 MySQL의 진단 기능인 `optimizer_trace`로 추적할 수 있습니다. `optimizer_trace`는 optimizer가 후보를 수집하고 비용을 계산해 계획을 결정하는 전 과정을 JSON으로 기록합니다. 세션에서 trace를 켜고 쿼리를 실행한 뒤 `information_schema.optimizer_trace`를 조회합니다. 전체 JSON이 약 9KB이므로 핵심 키만 `grep`으로 추려 봅니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -N -r -e "
SET optimizer_trace = 'enabled=on';
SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;
SELECT trace FROM information_schema.optimizer_trace;" 2>/dev/null \
  | grep -E '"(rows_for_plan|cost_for_plan|access_type|recheck_reason|index_provides_order|plan_changed)"'
```

`grep`으로 필터링한 결과는 다음과 같습니다.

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

`cost_for_plan` 값은 실행 시점마다 조금씩 달라질 수 있습니다. trace 내부의 `range_scan_alternatives`에는 `"in_memory": 0.02`처럼 해당 인덱스의 page가 현재 buffer pool에 얼마나 올라와 있는지 비율이 기록되며, optimizer가 이 비율을 비용 계산에 반영하기 때문입니다. 재시작 직후 첫 실행에서 저장한 전체 trace([`results/optimizer-trace-no-hint.json`](../results/optimizer-trace-no-hint.json))의 단계별 핵심 값을 요약하면 다음과 같습니다.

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

비용을 비교하는 `considered_execution_plans` 단계까지는 optimizer의 결론도 `idx_created_at` range scan이었습니다. 풀 스캔 비용 218,654에 비해 6,730으로 훨씬 저렴했고, 3단계에서 `USE INDEX`로 얻은 계획과 동일합니다. 계획이 뒤집힌 지점은 그다음 단계인 `reconsidering_access_paths_for_index_ordering`입니다. `LIMIT 10`이 추정 행 수 7,041에 비해 매우 작다는 이유(`low_limit`)로 정렬 순서의 인덱스를 재검토하고, 균등 분포 가정에 따라 PRIMARY를 2,719행만 읽으면 된다고 판단해 `plan_changed: true`를 기록합니다.

같은 쿼리에 `USE INDEX (idx_created_at)`를 붙여 trace를 추출하면([`results/optimizer-trace-use-index.json`](../results/optimizer-trace-use-index.json)) 마지막 재검토 단계만 다음과 같이 바뀝니다.

```text
reconsidering_access_paths_for_index_ordering
  index_order_summary           index: idx_created_at, index_provides_order: false, plan_changed: false
considering_tmp_tables
  adding_sort_to_table: orders
```

`FOR` 절 없이 작성한 index hint는 행 조회뿐 아니라 `ORDER BY` 정렬 처리에도 함께 적용되므로, 재검토 단계의 후보 목록에서 PRIMARY가 제외됩니다. 즉, `USE INDEX`는 앞 단계의 비용 계산을 수정한 것이 아닙니다. 기본 비용 계산은 처음부터 정확했고, hint는 마지막 재검토 단계에서 실행 계획이 뒤집히는 것만 차단했습니다. 5단계의 `prefer_ordering_index=off`가 같은 효과를 낸 이유도 바로 이 재검토 단계를 비활성화하기 때문입니다.

## 부록. 실무 적용 기준

실무에서 index hint 적용 여부를 판단할 때 가장 신뢰할 수 있는 근거는 **`EXPLAIN`의 추정 `rows`와 실제 `Handler_read_*`의 괴리**입니다. 이 실습에서는 추정 2,719행 대 실측 1,993,008행으로 733배 차이가 났습니다. 만약 두 값이 비슷한데도 쿼리가 느리다면 인덱스 선택 오류가 아니라 쿼리 구조나 데이터량 자체의 문제이므로 hint로 해결되지 않습니다.

`WHERE` 조건 컬럼과 `ORDER BY` 정렬 컬럼이 다르고 `LIMIT` 값이 작은 쿼리는 이 문제가 가장 자주 발생하는 전형적인 패턴입니다. Optimizer는 정렬 순서와 일치하는 인덱스를 읽다가 조기 종료하는 계획을 선호하며, 이 계획의 실제 비용은 대상 행이 정렬 순서상 어디에 위치하느냐에 따라 수백 배 달라집니다. 예를 들어 같은 쿼리가 `ORDER BY id DESC`였다면 PRIMARY를 뒤에서부터 읽어 곧바로 10건을 찾았을 것이므로, 그때는 오히려 optimizer의 PRIMARY 선택이 최선입니다. 날짜 조건의 범위가 달라져도 계획은 바뀝니다. 이 실습에서 조건을 `'2026-12-14 00:00:00'`으로 좁히면 optimizer는 hint 없이도 `idx_created_at`을 선택합니다.

index hint는 특정 시점의 데이터 분포에 대한 판단을 SQL 코드에 고정하는 장치입니다. 시간이 지나 데이터 분포가 바뀌면 hint가 오히려 병목이 될 수 있고, 지정한 인덱스가 삭제되면 쿼리가 `Key 'idx_created_at' doesn't exist in table 'orders'` 오류로 실패합니다. 따라서 코드에 hint를 추가할 때는 근거가 된 `EXPLAIN`과 실측 지표를 주석이나 PR에 함께 남겨 두어야 추후 유지보수 시 제거 여부를 판단할 수 있습니다.

## 참고 문서

1. [MySQL 8.4 Reference Manual: Index Hints](https://dev.mysql.com/doc/refman/8.4/en/index-hints.html)
2. [MySQL 8.4 Reference Manual: Optimizer Hints](https://dev.mysql.com/doc/refman/8.4/en/optimizer-hints.html)
3. [MySQL 8.4 Reference Manual: Switchable Optimizations](https://dev.mysql.com/doc/refman/8.4/en/switchable-optimizations.html)
4. [MySQL 8.4 Reference Manual: LIMIT Query Optimization](https://dev.mysql.com/doc/refman/8.4/en/limit-optimization.html)
5. [MySQL 8.4 Reference Manual: EXPLAIN Output Format](https://dev.mysql.com/doc/refman/8.4/en/explain-output.html)
