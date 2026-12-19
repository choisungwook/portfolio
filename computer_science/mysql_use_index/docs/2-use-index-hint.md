# 2. USE INDEX 문법과 사용 전후 비교

**목차**

- [이 시나리오의 목표](#이-시나리오의-목표)
- [USE INDEX 문법](#use-index-문법)
- [USE INDEX가 필요한 이유: optimizer는 행의 위치를 모른다](#use-index가-필요한-이유-optimizer는-행의-위치를-모른다)
  - [주문 시각(`created_at`)으로 먼저 찾는 방법](#주문-시각created_at으로-먼저-찾는-방법)
  - [주문 번호(`id`) 순으로 읽는 방법](#주문-번호id-순으로-읽는-방법)
  - [옵티마이저가 PRIMARY를 선택한 이유](#옵티마이저가-primary를-선택한-이유)
- [실행 경로 비교](#실행-경로-비교)
  - [다음 페이지가 버퍼 풀에 있는지 어떻게 알까?](#다음-페이지가-버퍼-풀에-있는지-어떻게-알까)
  - [두 경로는 언제 읽기를 멈출까?](#두-경로는-언제-읽기를-멈출까)
- [실습](#실습)
  - [1. hint 없는 쿼리의 실행 계획 확인](#1-hint-없는-쿼리의-실행-계획-확인)
  - [2. 실제로 읽은 행과 page 측정](#2-실제로-읽은-행과-page-측정)
  - [3. USE INDEX 적용 후 실행 계획과 측정](#3-use-index-적용-후-실행-계획과-측정)
  - [4. 조건이 넓어졌는데 hint가 남은 경우 측정](#4-조건이-넓어졌는데-hint가-남은-경우-측정)
  - [5. 인덱스 이름이 바뀐 경우 확인](#5-인덱스-이름이-바뀐-경우-확인)
- [부록 A. 실무 적용 기준](#부록-a-실무-적용-기준)
- [부록 B. optimizer_trace로 계획이 바뀌는 단계 확인](#부록-b-optimizer_trace로-계획이-바뀌는-단계-확인)
- [참고 문서](#참고-문서)

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | MySQL index hint(`USE INDEX`) |
| 사용 도구 | `EXPLAIN`, [`measure.sh`](../measure.sh) |
| 입력 | `orders` 200만 행, `idx_created_at`, PRIMARY 560MB, buffer pool 256MB |
| 작업 | 1. hint 없는 실행 계획 확인, 2. 실제 읽은 행과 page 측정, 3. `USE INDEX` 적용 후 측정, 4. 조건이 넓어졌는데 hint가 남은 경우 측정, 5. 인덱스 이름이 바뀐 경우 확인 |
| 달성할 것 | `USE INDEX` 문법을 쓰고, 같은 hint가 조건에 따라 42배 빠르게도 100배 느리게도 만든다는 것을 page 수로 확인 |

## USE INDEX 문법

[앞에서 본 예제](./1-feature-map.md#옵티마이저의-인덱스-후보-선정)에서는 옵티마이저가 조회 조건을 보고 인덱스 두 개를 후보로 추렸습니다. 개발자는 `FROM` 절의 테이블 이름 뒤에 `USE INDEX (인덱스 이름, ...)`를 붙여 **후보로 허용할 인덱스**를 제한할 수 있습니다.

`USE INDEX`를 붙인 기본 형태는 다음과 같습니다.

```sql
SELECT id, customer_id, amount, created_at
FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-12-13 00:00:00'
ORDER BY id LIMIT 10;
```

`USE INDEX`는 지정한 인덱스를 강제하지 않습니다. optimizer가 고를 수 있는 후보를 나열한 인덱스로 줄일 뿐이며, 그 인덱스를 쓰는 비용이 풀 스캔보다 크다고 판단하면 optimizer는 풀 스캔을 선택합니다. 같은 자리에 쓰는 hint는 네 가지이며, 각 hint의 차이는 optimizer에게 선택 재량을 얼마나 남겨 두는지에 있습니다.

| hint | optimizer가 받는 지시 | 풀 스캔 선택 |
| --- | --- | --- |
| `USE INDEX (a, b)` | 나열한 인덱스만 후보로 삼는다 | 가능 |
| `FORCE INDEX (a)` | `USE INDEX`와 같되 풀 스캔 비용을 매우 높게 가정한다 | 지정한 인덱스로 행을 찾을 수 없을 때만 가능 |
| `IGNORE INDEX (a)` | 나열한 인덱스를 후보에서 뺀다 | 가능 |
| `USE INDEX ()` | 어떤 인덱스도 후보로 쓰지 않는다 | 풀 스캔만 남음 |

MySQL 8.0.20부터는 같은 의도를 주석 형태의 optimizer hint(`SELECT /*+ INDEX(orders idx_created_at) */ ...`)로도 쓸 수 있습니다. 두 형태는 인덱스 이름이 틀렸을 때의 반응이 다르며, 실습 5단계에서 확인합니다.

## USE INDEX가 필요한 이유: optimizer는 행의 위치를 모른다

먼저 `USE INDEX` 없이 2026년 12월 13일 0시부터 들어온 주문 중 주문 번호(`id`)가 가장 작은 10건을 조회합니다.

```sql
SELECT id, customer_id, amount, created_at
FROM orders
WHERE created_at >= '2026-12-13 00:00:00'
ORDER BY id
LIMIT 10;
```

이 쿼리에서 `WHERE`는 **주문 시각(`created_at`)**으로 대상을 좁히고, `ORDER BY`는 **주문 번호(`id`)**가 작은 순서로 결과를 요청합니다. 그런데 `idx_created_at`은 주문 시각 순으로, `PRIMARY`는 주문 번호 순으로 정렬되어 있습니다. 어느 쪽부터 읽느냐에 따라 10건을 확정하기까지 필요한 작업이 달라집니다.

![날짜 인덱스에서는 12월 13일부터 7,041건을 확인하고 정렬한다. PRIMARY에서는 주문 번호 순으로 날짜를 확인하다가 10건을 찾으면 멈춘다.](../imgs/order-limit-paths.png)

위쪽 경로는 12월 13일 이전 주문을 건너뛰고, 아래쪽 경로는 그 주문들을 하나씩 검사합니다. 칸은 읽는 순서를 보여 주기 위해 그렸으며 실제 건수에 비례하지 않습니다.

### 주문 시각(`created_at`)으로 먼저 찾는 방법

`FROM` 절에 `USE INDEX (idx_created_at)`을 붙입니다. 실습에서 MySQL은 주문 시각(`created_at`)을 기준으로 인덱스의 일부 구간을 읽는 계획을 선택했습니다.

```sql
SELECT id, customer_id, amount, created_at
FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-12-13 00:00:00'
ORDER BY id
LIMIT 10;
```

`EXPLAIN` 결과는 `key = idx_created_at`, `type = range`입니다. `Extra`의 `Using filesort`는 별도로 정렬한다는 뜻입니다.

실습에서 날짜 인덱스를 만들 때 지정한 열은 하나입니다. 아래 구문은 이미 [초기화 과정](../db/init.sql)에서 실행했습니다.

```sql
CREATE INDEX idx_created_at ON orders (created_at);
```

그런데 이 Secondary Index의 리프에는 **주문 시각(`created_at`)과 주문 번호(`id`)가 함께 저장됩니다.** InnoDB가 원래 주문을 찾아갈 수 있도록 기본 키를 자동으로 넣기 때문입니다. 주문 시각이 같을 때만 주문 번호 순으로 정렬되므로, 날짜가 다른 주문까지 전체가 `id` 순이라는 보장은 없습니다.

![12월 13일 첫 주문의 id 1992960으로 PRIMARY의 루트와 중간 페이지를 거쳐 해당 리프에서 고객 번호와 금액을 찾는다.](../imgs/date-pk-lookup.png)

1. **날짜로 시작 위치 찾기.** `idx_created_at`에서 12월 13일 0시로 바로 이동합니다. 첫 항목의 주문 번호는 `1992960`입니다.
2. **주문 번호로 한 행 찾기.** 이 인덱스에는 `customer_id`와 `amount`가 없습니다. InnoDB는 `PRIMARY`의 루트에서 주문 번호 `1992960`이 속한 범위를 따라 해당 리프 페이지로 내려갑니다. 여기서 고객 번호 `50241`과 금액 `30520`을 읽습니다. 주문 번호 1부터 차례로 검사할 필요가 없습니다.

[실행 기록](../results/measurements.txt)에서 날짜 조건을 만족하는 주문은 7,041건입니다. 주문마다 기본 키로 다시 찾는 비용이 들지만, 이 실습에서는 약 199만 행의 날짜를 하나씩 검사하는 것보다 빨랐습니다. 여러 주문이 같은 페이지에 있으면 버퍼 풀에서 해당 페이지를 재사용할 수 있으므로 주문을 찾을 때마다 디스크를 읽는 것도 아닙니다.

왜 날짜 인덱스에서 처음 10건만 읽고 멈출 수 없을까요? `WHERE`는 12월 13일 0시부터 들어온 주문을 남깁니다. 이 중에서 `ORDER BY id`가 주문 번호가 작은 순서를 정하고, `LIMIT 10`이 **그 순서의 앞 10건**을 반환하도록 합니다.

가령 주문 시각(`created_at`) 순으로 열 번째까지 읽었을 때 주문 번호(`id`)가 111부터 120까지였는데, 열한 번째 주문의 번호가 105라면 120 대신 105가 결과에 들어가야 합니다. 이 실습의 데이터는 시각과 번호가 함께 증가하지만 테이블 정의가 그 관계를 보장하지는 않습니다. 그래서 이 실행 계획에서는 7,041건 모두를 정렬 후보로 확인해야 합니다.

### 주문 번호(`id`) 순으로 읽는 방법

앞 쿼리에서 **`USE INDEX (idx_created_at)`만 뺍니다.** 주문 시각(`created_at`) 조건과 주문 번호(`id`) 정렬 순서, 반환 건수는 그대로입니다.

```sql
SELECT id, customer_id, amount, created_at
FROM orders
WHERE created_at >= '2026-12-13 00:00:00'
ORDER BY id
LIMIT 10;
```

이 실습에서는 힌트가 없을 때 `EXPLAIN`에 `key = PRIMARY`, `type = index`가 표시됐습니다. 옵티마이저가 주문 번호 순으로 읽는 경로를 선택했으므로 `Using filesort`가 없습니다.

왜 주문 번호(`id`)가 1인 주문부터 읽을까요? 이 실행 계획에서 사용하는 `PRIMARY`는 주문 번호 순으로 정렬되어 있습니다. `ORDER BY id`는 기본적으로 오름차순(`ASC`)이고, `WHERE`에는 주문 시각(`created_at`) 조건만 있습니다. 날짜만으로는 몇 번 주문부터 읽어야 할지 알 수 없으므로 가장 작은 주문 번호부터 읽습니다. [실습 데이터](../db/init.sql)에서 그 값이 `1`입니다.

예를 들어 `WHERE`에 `AND id >= 1000000`을 추가하면 `PRIMARY`에서 주문 번호가 100만 이상인 첫 행부터 탐색할 수 있습니다. 다만 이렇게 하면 100만 미만인 주문은 조회 대상에서 제외됩니다.

원래 쿼리에서는 주문을 하나씩 읽으며 주문 시각(`created_at`)을 확인하고, 12월 13일 0시부터 들어온 주문만 결과에 담습니다. 이미 주문 번호 순으로 읽고 있으므로 뒤에 더 작은 번호가 나올 수 없습니다. 따라서 **조건을 만족하는 열 번째 주문을 찾는 즉시** 정렬 없이 멈출 수 있습니다.

이 방법의 비용은 열 번째 주문이 어디에 있는지에 달려 있습니다. 처음 10건이 모두 조건을 만족하면 10건만 읽으면 되지만, 최근 주문이 맨 뒤에 몰려 있다면 앞쪽 주문을 거의 모두 읽어야 합니다.

### 옵티마이저가 PRIMARY를 선택한 이유

옵티마이저는 같은 쿼리의 두 실행 경로를 비교할 때 실행 전에 각 방법으로 몇 행을 읽고 어떤 추가 작업을 해야 할지 추정합니다. 이 실습의 [실행 계획 기록](../results/optimizer-trace-no-hint.json)을 보면 처음에는 `idx_created_at`을 선택했습니다. 이후 `ORDER BY id LIMIT 10`을 고려하면서 정렬을 피하고 일찍 멈출 수 있는 `PRIMARY`로 계획을 바꿨습니다.

옵티마이저는 **12월 13일 0시부터 들어온 주문 7,041건**이 주문 번호(`id`) 순으로 정렬된 `PRIMARY`의 앞부분부터 뒷부분까지 고르게 섞여 있다고 가정했습니다. 이 가정에 따르면 앞에서부터 약 2,719행을 읽으면 그중 10건을 찾을 수 있습니다. 하지만 [실습 데이터](../db/init.sql)에서는 주문 번호가 1씩 커질 때마다 주문 시각도 15초씩 늦어집니다. 12월 13일 0시에 들어온 첫 주문의 번호가 이미 `1992960`입니다. **결과는 10건이지만 첫 한 건을 만나기까지 약 199만 행을 읽습니다.**

![12월 13일부터 들어온 주문 7,041건이 주문 번호 전 구간에 고르게 퍼지면 약 2,719행에서 10건을 찾을 것으로 예상했지만, 실제 주문은 끝에 몰려 1,992,969번째 행에서 멈춘다.](../imgs/order-limit-estimate.png)

두 가로축은 모두 주문 200만 건을 나타냅니다. 축 위의 회색 점은 분포를 보여 주는 예시로, 실제로는 마지막 약 0.35% 구간에 7,041건이 모두 모여 있어 점 묶음을 확대했습니다. 각 확대 상자에서는 **점 하나가 조건에 맞는 주문 한 건**입니다. 왼쪽부터 파란 점 아홉 개를 지나 주황색 점에서 멈추므로 뒤의 회색 점은 읽지 않습니다. 예상 구간의 점 위치는 설명을 위한 예시입니다.

이 실습에서는 주문 번호가 1부터 빈틈없이 이어지므로 열 번째 주문의 번호 `1992969`가 곧 읽은 순서입니다. 반면 아래 실습의 `Handler_read_next`는 다음 행을 요청한 횟수를 세므로 주문 번호와 일치하지 않습니다.

`ANALYZE TABLE`로 통계를 갱신해도 날짜 조건에 맞는 주문이 `id` 순서상 어디에 몰려 있는지까지 알 수는 없습니다. 이 쿼리에서 추정이 크게 빗나간 부분은 **조건에 맞는 주문의 총개수보다 열 번째 주문을 만나는 위치**입니다.

## 실행 경로 비교

[측정 원본](../results/measurements.txt)에서 두 경로의 결과를 비교하면 다음과 같습니다.

| 조건 | 읽기 시작점 | 별도 정렬 | 읽어 온 페이지(누적) | 실행 시간 |
| --- | --- | --- | ---: | ---: |
| 힌트 없음 | `PRIMARY`의 첫 주문 | 없음 | 35,631 | 1,152.3ms |
| `USE INDEX (idx_created_at)` | 12월 13일 0시 | 있음 | 165 | 27.3ms |

표의 두 번째 쿼리를 따라가 보겠습니다. **165페이지는 16KB짜리 페이지를 누적 165장 읽어 왔다는 뜻**입니다.

![① 날짜 인덱스 힌트를 붙여 주문 10건을 요청한다. ② 버퍼 풀에 없는 페이지를 16KB 단위로 읽는다. ③ 파란 칸 165개가 누적 읽기량 2,640KB를 나타낸다.](../imgs/page-read-volume.png)

1. **SQL 실행**. `LIMIT 10`은 앱에 반환할 주문 수를 제한합니다. 읽어 올 페이지 수를 10장으로 제한하지는 않습니다.
2. **페이지 읽기**. 그림에서는 주문 번호 `1992960`이 들어 있는 `PRIMARY`의 리프 페이지를 P라고 불렀습니다. P가 버퍼 풀에 없다면 InnoDB는 **P 전체**를 읽어 옵니다. 그림처럼 바로 앞 주문 `1992959`가 같은 페이지에 있다면 그 행의 데이터도 메모리에 올라오지만, 12월 13일 이전 주문이므로 결과에는 포함되지 않습니다. 그림의 행 배치는 설명을 위한 예시입니다.
3. **누적량 확인**. 파란 칸 하나는 페이지 한 장을 읽은 양입니다. 165장을 읽었으므로 총 `165 × 16KB = 2,640KB`입니다. 페이지 전체를 읽어 왔다고 해서 그 안의 모든 행을 하나씩 검사했다는 의미는 아닙니다.

[`measure.sh`](../measure.sh)의 `disk_reads`는 쿼리 전후 서버 전체의 `Innodb_pages_read` 증가분입니다. 이 값에는 날짜 인덱스와 `PRIMARY` 외에도 미리 읽은 페이지나 메타데이터가 포함될 수 있습니다. 같은 페이지를 내보냈다가 다시 읽으면 또 집계되므로 서로 다른 페이지의 개수나 물리 장치에 보낸 읽기 요청 횟수와도 다릅니다.

힌트가 없을 때는 `PRIMARY`를 거의 끝까지 훑어 약 216배 많은 35,631장을 읽었습니다. 256MB 버퍼 풀에 동시에 담을 수 있는 양을 넘어도 [기존 페이지를 교체](./1-feature-map.md#버퍼-풀이-가득-찼을-때의-페이지-교체)하며 계속 읽을 수 있습니다.

### 다음 페이지가 버퍼 풀에 있는지 어떻게 알까?

힌트 없이 `PRIMARY`를 읽을 때 MySQL은 버퍼 풀에 올라온 리프 페이지에서 주문마다 `created_at`을 확인합니다. 페이지 P의 마지막 행까지 확인해도 10건이 모이지 않으면 InnoDB는 P에 기록된 **다음 리프 페이지 번호**를 따라갑니다.

![페이지 P에서 주문을 확인한 뒤 다음 페이지 Q를 페이지 해시로 찾는다. Q가 없을 때만 디스크에서 읽는다.](../imgs/buffer-page-lookup.png)

InnoDB는 메모리에 **페이지 해시**라는 조회표를 유지합니다. 그림에서 Q를 찾는 열쇠는 테이블스페이스 번호와 페이지 번호의 조합인 `(7, 42)`입니다. [InnoDB의 페이지 해시 조회 함수](https://dev.mysql.com/doc/dev/mysql-server/8.4.11/buf0buf_8h.html)는 이 조합으로 페이지의 관리 정보를 찾습니다.

- Q가 버퍼 풀에 있으면 메모리에서 사용합니다. 이미 읽어 오는 중이면 완료를 기다립니다.
- Q가 없으면 디스크에서 Q 한 장(16KB)을 버퍼 풀로 읽어 옵니다.

이제 Q의 첫 행부터 날짜를 확인합니다. 두 그림의 페이지 번호와 각 페이지에 담긴 주문의 범위는 설명을 위한 예시입니다.

### 두 경로는 언제 읽기를 멈출까?

![PRIMARY는 페이지 Q에서 열 번째 주문을 찾으면 멈춘다. 날짜 인덱스는 열 번째 주문을 지나 7,041번째까지 읽고 주문 번호로 정렬한다.](../imgs/scan-stop.png)

- **주문 번호 순(`PRIMARY`)**으로 읽으면 이미 `ORDER BY id` 순서입니다. P에서 8건을 찾고 Q에서 2건을 더 찾으면 `LIMIT 10`을 채웁니다. 열 번째 주문 `1992969`에서 멈추므로 같은 페이지에 있는 `1992970`은 검사할 필요가 없습니다.
- **주문 시각 순(`idx_created_at`)**으로 읽으면 뒤에 더 작은 주문 번호가 나올 수 있습니다. 따라서 열 번째 주문을 지나 다음 페이지로 계속 넘어갑니다. 이 실습에서는 날짜 조건에 맞는 7,041건을 모두 확인해야 범위 탐색이 끝납니다. MySQL은 이 중 `id`가 가장 작은 10건을 주문 번호 순으로 반환합니다.

## 실습

실행 계획부터 빠르게 비교하려면 [EXPLAIN ANALYZE 1분 실습](./explain-analyze.md)에서 예상 행 수와 실제 행 수를 확인하세요.

[실습 환경 준비](./setup.md)에 따라 컨테이너를 띄운 상태에서 workspace 루트에서 실행합니다. 5단계를 제외하면 읽기 쿼리만 실행하며, 5단계도 인덱스 이름을 바꿨다가 원래대로 되돌립니다. 실행 시간은 같은 장비에서도 실행마다 흔들리지만 `disk_reads`와 `Handler_read_*`는 거의 같게 나오므로, 비교는 page 수를 기준으로 살펴봅니다.

### 1. hint 없는 쿼리의 실행 계획 확인

먼저 hint 없이 `EXPLAIN`을 실행해 optimizer가 어떤 인덱스를 고르는지 확인합니다.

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

`possible_keys`에 `idx_created_at`이 후보로 있는데도 `key`는 `PRIMARY`입니다. `type: index`는 PRIMARY를 처음부터 순서대로 읽겠다는 뜻이고, `rows: 2719`는 앞에서 설명한 균등 분포 가정의 추정치입니다.

### 2. 실제로 읽은 행과 page 측정

buffer pool을 비운 상태(`--cold`)에서 쿼리를 실행해 추정과 실제를 비교합니다.

```bash
./measure.sh --cold "SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10"
```

조회된 10행 아래에 출력되는 측정 결과입니다.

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

`Handler_read_next: 1993008`은 PRIMARY 첫 행부터 약 199만 번 다음 행을 요청했다는 뜻이며, optimizer 추정(2,719행)의 733배입니다. `disk_reads: 35631`은 PRIMARY leaf page 거의 전체(약 557MB)에 해당합니다.

### 3. USE INDEX 적용 후 실행 계획과 측정

`USE INDEX (idx_created_at)`를 붙여 후보를 좁힌 뒤 실행 계획과 실측을 확인합니다.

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

계획이 `type: range`로 바뀌어 조건에 맞는 7,041항목만 읽었고, `Using filesort`가 붙었지만 정렬 대상이 7,041행이라 순식간에 끝납니다. optimizer가 피하려던 정렬이 사실은 이 쿼리에서 가장 부담이 적은 단계였습니다.

hint 적용 전후를 나란히 놓으면 차이는 다음과 같습니다.

| 지표 | hint 없음 | `USE INDEX (idx_created_at)` | 배율 |
| --- | --- | --- | --- |
| 실행 시간 (cold) | 1,152.3ms | 27.3ms | 42배 |
| 실행 시간 (warm) | 1,011.7ms | 15.8ms | 64배 |
| 디스크에서 읽은 page (cold) | 35,631 | 165 | 216배 |
| `Handler_read_next` | 1,993,008 | 7,081 | 281배 |

warm 실행에서도 hint 없는 쪽이 느린 이유는 PRIMARY(35,840 page)가 buffer pool(16,384 page)보다 커서, 뒤쪽 page를 읽는 동안 앞쪽 page가 캐시에서 밀려나기 때문입니다.

### 4. 조건이 넓어졌는데 hint가 남은 경우 측정

hint는 붙인 시점의 데이터 분포에 대한 판단을 SQL에 고정합니다. 같은 쿼리에서 날짜 조건만 바꿔 보며, 동일한 `USE INDEX`가 언제 이득이 되고 언제 손해가 되는지 확인합니다. 조건 시작일이 앞으로 갈수록 조건에 맞는 행이 많아지고, 그 행들이 PRIMARY 앞쪽부터 나타납니다.

세 날짜 조건에서 hint 없음, `USE INDEX`, `FORCE INDEX`의 계획을 먼저 확인합니다. 아래는 가장 넓은 `'2026-01-02'` 조건의 예시이며, 다른 날짜도 같은 방식으로 바꿔 실행합니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
EXPLAIN SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-01-02 00:00:00' ORDER BY id LIMIT 10;
EXPLAIN SELECT id, customer_id, amount, created_at FROM orders USE INDEX (idx_created_at)
WHERE created_at >= '2026-01-02 00:00:00' ORDER BY id LIMIT 10;
EXPLAIN SELECT id, customer_id, amount, created_at FROM orders FORCE INDEX (idx_created_at)
WHERE created_at >= '2026-01-02 00:00:00' ORDER BY id LIMIT 10;" 2>/dev/null
```

`'2026-01-02'` 조건의 세 `EXPLAIN`에서 핵심 컬럼만 정리하면 다음과 같습니다.

```text
hint 없음    | type: index | key: PRIMARY        | rows:      20 | Using where
USE INDEX    | type: ALL   | key: NULL           | rows: 1914538 | Using where; Using filesort
FORCE INDEX  | type: range | key: idx_created_at | rows:  957269 | Using index condition; Using MRR; Using filesort
```

`USE INDEX (idx_created_at)`를 붙였는데도 `key`는 `NULL`, `type`은 `ALL`로 나타납니다. hint가 무시된 것이 아닙니다. hint 때문에 PRIMARY 순서 스캔이 후보에서 빠지자, optimizer에게 남은 선택지는 "`idx_created_at`으로 199만 행을 읽고 행마다 PRIMARY를 조회하는 방식"과 "테이블 풀 스캔 후 정렬하는 방식" 둘뿐이었습니다. 그중 풀 스캔 쪽이 비용이 덜 든다고 판단해 이를 선택한 결과입니다. 반면 `FORCE INDEX`는 풀 스캔까지 막아 버리므로 199만 번의 PK lookup을 그대로 강행합니다.

각 쿼리를 `./measure.sh --cold "<쿼리>"`로 측정한 결과입니다. 이 표의 값은 모두 같은 날 연달아 측정한 것이라, 2~3단계의 시간과 조금 다릅니다.

| 날짜 조건 | 조건에 맞는 행 | hint 없음 | `USE INDEX` | `FORCE INDEX` | 결과 |
| --- | --- | --- | --- | --- | --- |
| `'2026-12-13'` | 7,041 | 954.0ms, 35,630 page | 10.3ms, 165 page | - | hint가 92배 빠름 |
| `'2026-12-01'` | 76,161 | 394.3ms, 34,418 page | 73.4ms, 1,479 page | - | hint가 5배 빠름 |
| `'2026-01-02'` | 1,994,241 | **4.9ms, 180 page** | 518.0ms, 35,763 page | 1,816.6ms, 38,022 page | **hint가 106배 느림** |

조건이 넓어질수록 hint 없는 쪽은 빨라지고 hint를 붙인 쪽은 느려집니다. hint가 없으면 optimizer는 PRIMARY를 앞에서부터 읽다가 10건이 모이면 멈추는데, `'2026-01-02'`처럼 대상 행이 테이블 앞쪽부터 있으면 5,808행만 읽고 끝납니다. 같은 hint가 붙어 있으면 그 조기 종료 경로가 막혀 테이블 전체를 읽고 정렬합니다. `'2026-12-01'`에서도 hint 쪽 `page_requests`는 242,398회로 hint 없는 쪽(114,709회)보다 이미 많았으며, 디스크에서 읽은 page 수가 적어 아직 실행 시간에서 앞서고 있었을 뿐입니다.

이 결과는 hint가 "특정 시점의 데이터 분포"에 대한 판단이라는 점을 보여 줍니다. 배치 작업의 기준일이 파라미터로 바뀌거나 오래된 데이터가 정리되어 분포가 달라지면, 한때 42배 빠르게 만들던 hint가 그대로 100배 느리게 만드는 원인이 됩니다. `FORCE INDEX`는 optimizer의 마지막 회피 경로인 풀 스캔까지 막으므로 손해가 더 커집니다.

### 5. 인덱스 이름이 바뀐 경우 확인

index hint는 인덱스 이름을 SQL 문자열에 하드코딩합니다. 인덱스 이름을 바꾼 뒤 optimizer hint와 index hint가 각각 어떻게 반응하는지 확인하고, 이름을 원래대로 되돌립니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
ALTER TABLE orders RENAME INDEX idx_created_at TO idx_orders_created_at;
SELECT /*+ INDEX(orders idx_created_at) */ COUNT(*) FROM orders WHERE created_at >= '2026-12-13 00:00:00';
SHOW WARNINGS;
SELECT COUNT(*) FROM orders USE INDEX (idx_created_at) WHERE created_at >= '2026-12-13 00:00:00';" 2>&1 | grep -v password

docker compose exec -T mysql mysql -uroot -proot shop -e "
ALTER TABLE orders RENAME INDEX idx_orders_created_at TO idx_created_at;" 2>/dev/null
```

첫 번째 명령의 출력은 다음과 같습니다. 출력 순서는 stderr와 stdout이 섞이면서 앞뒤가 바뀔 수 있습니다.

```text
+----------+
| COUNT(*) |
+----------+
|     7041 |
+----------+
| Level   | Code | Message                                                             |
| Warning | 3128 | Unresolved name `orders`@`select#1` `idx_created_at` for INDEX hint |
ERROR 1176 (42000) at line 5: Key 'idx_created_at' doesn't exist in table 'orders'
```

optimizer hint(`/*+ INDEX(...) */`)는 없는 인덱스 이름을 경고로만 남기고 hint를 무시한 채 쿼리를 실행합니다. 반면 index hint(`USE INDEX`)는 `ERROR 1176`으로 쿼리 자체가 실패합니다. 인덱스 정리나 이름 변경 같은 스키마 작업 하나가 hint를 쓰는 쿼리에서는 단순한 성능 저하를 넘어 곧바로 장애로 이어질 수 있으므로, 스키마를 변경하기 전에 hint를 쓰는 쿼리를 미리 검색해 함께 확인해야 합니다.

## 부록 A. 실무 적용 기준

hint를 붙일지 판단하는 가장 확실한 근거는 **`EXPLAIN`의 `rows` 추정과 실제 `Handler_read_*`의 괴리**입니다. 이 실습에서는 추정 2,719행 대 실측 1,993,008행이었습니다. 두 값이 비슷한데도 쿼리가 느리다면 인덱스 선택이 아니라 쿼리 구조나 데이터량의 문제이므로 hint로 해결되지 않습니다.

`WHERE` 조건 컬럼과 `ORDER BY` 컬럼이 다르고 `LIMIT`이 작은 쿼리가 이런 문제가 가장 자주 발생하는 패턴입니다. 다만 4단계에서 확인했듯이 이 패턴의 최선의 계획은 조건 범위에 따라 뒤집힙니다. hint를 코드에 넣을 때는 근거가 된 `EXPLAIN`과 측정값, 그리고 hint가 유효한 조건 범위를 주석이나 PR에 남겨 두어야 나중에 환경이 바뀌었을 때 유지할지 제거할지 판단할 수 있습니다. SQL을 고칠 수 있다면 `ORDER BY created_at, id`처럼 인덱스 순서에 맞춘 재작성이 인덱스 이름에 의존하지 않는 대안이지만, 정렬 기준이 바뀌므로 반환 결과가 같은지 데이터 전제를 먼저 확인해야 합니다.

## 부록 B. optimizer_trace로 계획이 바뀌는 단계 확인

이 부록은 optimizer 내부가 궁금할 때만 읽어도 됩니다. `optimizer_trace`는 optimizer가 후보를 모으고 비용을 계산해 계획을 정하는 과정을 JSON으로 기록하는 진단 기능입니다. 1단계 쿼리의 trace에서 핵심 키만 추립니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -N -r -e "
SET optimizer_trace = 'enabled=on';
SELECT id, customer_id, amount, created_at FROM orders
WHERE created_at >= '2026-12-13 00:00:00' ORDER BY id LIMIT 10;
SELECT trace FROM information_schema.optimizer_trace;" 2>/dev/null \
  | grep -E '"(rows_for_plan|cost_for_plan|access_type|recheck_reason|index_provides_order|plan_changed)"'
```

재시작 직후 저장한 전체 trace([`results/optimizer-trace-no-hint.json`](../results/optimizer-trace-no-hint.json))의 단계별 핵심 값을 요약하면 다음과 같습니다.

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

비용 비교 단계(`considered_execution_plans`)까지는 optimizer도 `idx_created_at` range scan을 골랐습니다. 계획이 뒤집힌 곳은 마지막 재검토 단계로, `LIMIT 10`이 추정 행 수 7,041보다 매우 작다는 이유(`low_limit`)로 정렬 순서를 제공하는 PRIMARY를 다시 검토해 `plan_changed: true`를 기록했습니다. `USE INDEX`를 붙인 trace([`results/optimizer-trace-use-index.json`](../results/optimizer-trace-use-index.json))에서는 이 단계의 후보에서 PRIMARY가 빠져 `plan_changed: false`가 됩니다. 즉 hint는 비용 계산을 고친 것이 아니라 마지막 단계에서 계획이 뒤집히는 것을 막았습니다. 이 재검토는 `optimizer_switch`의 `prefer_ordering_index` 플래그(기본값 `on`)에 의해 활성화되는 동작이므로, 세션에서 `SET optimizer_switch = 'prefer_ordering_index=off'`로 끄면 hint 없이도 같은 계획이 나옵니다.

## 참고 문서

1. [MySQL 8.4 Reference Manual: Index Hints](https://dev.mysql.com/doc/refman/8.4/en/index-hints.html)
2. [MySQL 8.4 Reference Manual: Optimizer Hints](https://dev.mysql.com/doc/refman/8.4/en/optimizer-hints.html)
3. [MySQL 8.4 Reference Manual: LIMIT Query Optimization](https://dev.mysql.com/doc/refman/8.4/en/limit-optimization.html)
4. [MySQL 8.4 Reference Manual: Switchable Optimizations](https://dev.mysql.com/doc/refman/8.4/en/switchable-optimizations.html)
5. [MySQL 8.4 Reference Manual: EXPLAIN Output Format](https://dev.mysql.com/doc/refman/8.4/en/explain-output.html)
