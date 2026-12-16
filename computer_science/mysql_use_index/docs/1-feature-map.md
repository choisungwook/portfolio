# 1. 기능 지도: 쿼리 한 줄이 인덱스를 고르고 page를 읽기까지

이 핸즈온은 `USE INDEX` 하나를 세 방향에서 봅니다. hint가 쿼리를 빠르게 만드는 경우, `COUNT(*)`에 붙였을 때 생기는 일, 그리고 그 과정을 눈으로 따라가는 3D 자료입니다. 세 문서 모두 "쿼리가 어느 B+Tree를 얼마나 넓게 읽는가"라는 같은 질문으로 수렴하므로, 그 질문에 답하는 데 필요한 MySQL 내부 구조를 먼저 정리합니다.

## 기능과 시나리오

SQL 한 줄이 지나는 단계와 각 단계를 관측하는 도구, 그리고 index hint가 개입하는 위치입니다.

```mermaid
flowchart TD
  C["Client<br/>SQL 전송"] --> P["Parser<br/>USE INDEX를 테이블 속성으로 기록"]
  P --> O["Optimizer<br/>후보 인덱스의 비용 추정, 실행 계획 선택"]
  H["index hint<br/>USE / FORCE / IGNORE INDEX"] -. "후보 목록 변경" .-> O
  O --> E["Executor<br/>handler API로 행 요청"]
  E --> I["InnoDB<br/>B+Tree page 탐색"]
  I --> BP["Buffer Pool<br/>메모리의 page"]
  BP -. "없는 page만" .-> D["Disk<br/>orders.ibd"]
  O -. "EXPLAIN" .-> X1["실행 계획 관측"]
  E -. "Handler_read_*" .-> X2["읽은 행 수 관측"]
  D -. "Innodb_pages_read" .-> X3["디스크 page 수 관측"]
```

| 기능 | 쓰는 도구 | 시나리오 |
| --- | --- | --- |
| optimizer의 인덱스 선택과 `USE INDEX`의 효과 | `EXPLAIN`, `EXPLAIN ANALYZE`, `measure.sh` | [2. USE INDEX](./2-use-index-hint.md) |
| `USE INDEX`와 `FORCE INDEX`의 차이, hint가 손해인 경우 | `EXPLAIN`, `measure.sh` | [2. USE INDEX](./2-use-index-hint.md) |
| `COUNT(*)`가 고르는 인덱스와 hint의 영향 | `EXPLAIN`, `measure.sh` | [3. COUNT(*)와 USE INDEX](./3-count-use-index.md) |
| buffer pool 상태에 따른 실행 계획 변화와 고정 | `EXPLAIN`, `information_schema.innodb_buffer_page` | [3. COUNT(*)와 USE INDEX](./3-count-use-index.md) |
| 위 과정의 단계별 3D 재생 | `viz/index.html` | [4. 3D 자료](./4-3d-visualization.md) |

## 쿼리 비용은 optimizer가 고른 인덱스에서 정해진다

MySQL 서버는 SQL을 받으면 parser가 문법을 해석하고, optimizer가 실행 계획을 고르고, executor가 그 계획대로 storage engine에 행을 요청합니다. Executor와 InnoDB 사이의 인터페이스가 handler API이고, "인덱스의 첫 항목", "다음 항목", "이 key의 행" 같은 요청이 하나씩 넘어갑니다. `Handler_read_next` 같은 상태 변수는 이 요청의 횟수입니다.

InnoDB는 요청받은 행이 들어 있는 16KB page를 buffer pool에서 찾습니다. page가 있으면 메모리에서 읽고, 없으면 디스크에서 읽어 buffer pool에 올립니다. 쿼리 시간의 대부분은 이 page 읽기에서 나옵니다. 읽을 page 수는 어느 B+Tree의 어느 범위를 읽느냐로 정해지고, 그 결정은 optimizer 단계에서 이미 끝나 있습니다. Executor와 InnoDB는 계획을 고치지 않습니다.

Optimizer는 데이터를 읽어 보지 않고 통계로 판단합니다. 인덱스마다 "이 조건에 몇 행이 걸리는가"를 추정하고, 그 행을 읽는 데 드는 page 수와 정렬 비용을 더해 가장 싼 계획을 고릅니다. 통계는 행의 개수를 알려 주지만 그 행이 테이블의 어디에 있는지는 알려 주지 않습니다. [시나리오 2](./2-use-index-hint.md)의 느린 쿼리는 이 빈틈에서 나옵니다.

## InnoDB 테이블은 PRIMARY 트리 하나와 secondary 트리 여러 개다

InnoDB의 테이블은 PK 순서로 정렬된 B+Tree 하나이고, 이것을 clustered index라고 부릅니다. leaf page에 행 전체가 들어 있으므로 "테이블 풀 스캔"은 PRIMARY의 leaf를 처음부터 끝까지 읽는 일과 같습니다.

`CREATE INDEX`로 만드는 secondary index는 별도의 B+Tree입니다. leaf에는 인덱스 컬럼과 PK 값만 들어 있어 크기가 작습니다. 이 실습의 `orders`에서 PRIMARY는 560MB이고 secondary index는 39MB에서 54MB 사이입니다.

| | PRIMARY (clustered index) | secondary index |
| --- | --- | --- |
| leaf에 든 것 | 행 전체 | 인덱스 컬럼과 PK |
| 이 실습의 크기 | 35,840 page(560MB) | 2,468~3,431 page(39~54MB) |
| 정렬 순서 | `id` | 인덱스 컬럼, 그다음 `id` |
| 다른 컬럼이 필요할 때 | 추가 비용 없음 | 행마다 PK로 PRIMARY를 한 번 더 탐색 |

secondary index로 찾은 행에서 인덱스에 없는 컬럼을 읽으려면 PRIMARY를 root부터 다시 내려가야 합니다. 조건에 맞는 행이 적으면 이 비용은 작지만, 수십만 행이면 풀 스캔보다 커집니다. 필요한 컬럼이 모두 인덱스 안에 있어 PRIMARY를 읽지 않는 경우를 covering index라고 하고, `EXPLAIN`의 `Extra`에 `Using index`로 표시됩니다.

## 세 가지 관측 도구는 서로 다른 단계를 본다

| 도구 | 보는 단계 | 답하는 질문 |
| --- | --- | --- |
| `EXPLAIN` | Optimizer | 어느 인덱스를 골랐고 몇 행을 읽을 것으로 추정했는가 |
| `Handler_read_*` | Executor | 실제로 몇 행을 요청했는가 |
| `Innodb_pages_read` | InnoDB | 디스크에서 몇 page를 읽었는가 |

`EXPLAIN`의 `rows`는 추정이고 `Handler_read_*`는 실제입니다. 두 값이 크게 다르면 optimizer의 가정이 데이터와 어긋났다는 신호입니다. 시나리오 2에서 이 차이는 2,719 대 1,993,008입니다.

## 참고 문서

1. [MySQL 8.4 Reference Manual: Clustered and Secondary Indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html)
2. [MySQL 8.4 Reference Manual: The Optimizer Cost Model](https://dev.mysql.com/doc/refman/8.4/en/cost-model.html)
3. [MySQL 8.4 Reference Manual: Server Status Variables](https://dev.mysql.com/doc/refman/8.4/en/server-status-variables.html)
