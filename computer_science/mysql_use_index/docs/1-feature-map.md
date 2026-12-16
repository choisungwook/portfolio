# 1. 기능 지도: 쿼리 실행 흐름과 InnoDB 인덱스 구조

이 핸즈온은 MySQL의 `USE INDEX`를 세 가지 관점에서 다룹니다. index hint가 쿼리를 빠르게 만드는 경우, `COUNT(*)`에 붙였을 때 발생하는 현상, 그리고 그 내부 실행 과정을 3D 자료로 확인하는 과정입니다. 세 문서 모두 결국 **"쿼리가 어느 B+Tree를 얼마나 넓게 읽는가"**라는 하나의 질문으로 모입니다. 데이터베이스 내부 동작에 익숙하지 않은 소프트웨어 엔지니어도 이후 시나리오를 막힘없이 따라갈 수 있도록, MySQL의 쿼리 실행 단계와 InnoDB 저장 구조, 그리고 실행 계획 관측 도구를 먼저 정리합니다.

## 전체 실행 흐름과 시나리오 구성

SQL 한 줄이 MySQL 서버 안에서 거치는 단계, 각 단계를 관측하는 도구, 그리고 index hint가 개입하는 위치는 다음과 같습니다.

```mermaid
flowchart TD
  C["Client<br/>SQL 전송"] --> P["Parser<br/>USE INDEX를 테이블 속성으로 기록"]
  P --> O["Optimizer<br/>후보 인덱스의 비용 추정, 실행 계획 선택"]
  H["index hint<br/>USE / FORCE / IGNORE INDEX"] -. "후보 목록 변경" .-> O
  O --> E["Executor<br/>handler API로 행 요청"]
  E --> I["InnoDB<br/>B+Tree page 탐색"]
  I --> BP["Buffer Pool<br/>메모리의 page 캐시"]
  BP -. "없는 page만 디스크 읽기" .-> D["Disk<br/>orders.ibd"]
  O -. "EXPLAIN" .-> X1["실행 계획 관측"]
  E -. "Handler_read_*" .-> X2["읽은 행 수 관측"]
  D -. "Innodb_pages_read" .-> X3["디스크 page 수 관측"]
```

각 시나리오는 위 흐름의 특정 지점을 실측과 시각화로 검증합니다.

| 학습 주제 | 사용 도구 | 문서 |
| --- | --- | --- |
| optimizer의 인덱스 선택 원리와 `USE INDEX` 효과 | `EXPLAIN`, `EXPLAIN ANALYZE`, `measure.sh` | [2. USE INDEX의 동작 원리와 실행 계획 개선](./2-use-index-hint.md) |
| `USE INDEX`와 `FORCE INDEX`의 차이, hint가 손해인 조건 | `EXPLAIN`, `measure.sh` | [2. USE INDEX의 동작 원리와 실행 계획 개선](./2-use-index-hint.md) |
| `COUNT(*)`의 인덱스 선택 규칙과 hint의 영향 | `EXPLAIN`, `measure.sh` | [3. COUNT(*)와 USE INDEX의 관계](./3-count-use-index.md) |
| buffer pool 상태에 따른 실행 계획 변화와 고정 | `EXPLAIN`, `information_schema.innodb_buffer_page` | [3. COUNT(*)와 USE INDEX의 관계](./3-count-use-index.md) |
| 위 실행 과정의 단계별 3D 재생 | `viz/index.html` | [4. 3D 자료로 실행 과정 따라가기](./4-3d-visualization.md) |

## 쿼리 실행 4단계와 비용 결정 원리

MySQL 서버는 SQL을 받으면 네 단계로 처리합니다. 먼저 **Parser**가 SQL 문법을 해석해 내부 구조로 만들고, `USE INDEX` 같은 hint도 이 시점에 테이블 메타데이터로 기록합니다. 다음으로 **Optimizer**가 테이블과 인덱스의 통계를 바탕으로 여러 실행 전략의 예상 비용을 계산해 가장 저렴한 실행 계획을 선택합니다. 이어서 **Executor**가 확정된 실행 계획에 따라 스토리지 엔진인 **InnoDB**에 행을 요청하고, InnoDB가 실제 데이터를 찾아 돌려줍니다.

Executor와 InnoDB 사이의 인터페이스를 **handler API**라고 합니다. "인덱스의 첫 항목을 달라", "다음 항목을 달라", "특정 키에 해당하는 행을 달라" 같은 요청이 행 단위로 오가며, `Handler_read_next` 같은 상태 변수는 바로 이 API 호출 횟수를 기록합니다.

InnoDB는 디스크와 메모리 사이에서 데이터를 행 단위가 아니라 **16KB 크기의 page 단위**로 읽고 씁니다. 단 한 행만 필요하더라도 그 행이 속한 16KB page 전체를 읽어 와야 합니다. InnoDB는 요청받은 page를 먼저 메모리 캐시인 **buffer pool**에서 찾고, 메모리에 없을 때만 디스크에서 읽어 buffer pool에 올립니다. 쿼리 응답 시간의 대부분은 이 page 읽기 비용에서 결정됩니다. 그리고 어느 B+Tree의 어느 범위를 읽을지는 이미 Optimizer 단계에서 확정되며, Executor와 InnoDB는 실행 도중 계획을 바꾸지 않습니다.

Optimizer는 실제 데이터를 미리 읽어 보지 않고, 테이블에 저장된 통계 정보만으로 비용을 추정합니다. 인덱스마다 "조건에 맞는 행이 대략 몇 건인가"를 계산하고, 그 행을 읽는 데 드는 page I/O 비용과 정렬(CPU·메모리) 비용을 합산해 가장 싼 계획을 고릅니다. 문제는 통계가 조건에 맞는 행의 **개수**는 알려 주지만, 그 행들이 테이블의 **물리적 어느 위치**에 몰려 있는지는 알려 주지 않는다는 점입니다. [시나리오 2](./2-use-index-hint.md)에서 다루는 느린 쿼리는 바로 이 통계의 구조적 빈틈에서 발생합니다.

## InnoDB의 저장 구조: PRIMARY와 secondary index

MySQL의 기본 스토리지 엔진인 InnoDB는 모든 인덱스를 **B+Tree** 자료구조로 관리합니다. B+Tree는 최상단 root page와 중간 internal page를 거쳐 가장 아래층의 **leaf page**에 도달하는 정렬된 트리이며, leaf page들은 서로 양방향 링크로 연결되어 있어 특정 지점을 찾은 뒤 범위(range)를 순차적으로 읽기 유리합니다.

InnoDB에서 반드시 이해해야 할 핵심 특징은 **테이블 데이터 자체가 기본 키(PRIMARY KEY) 순서로 정렬된 하나의 B+Tree**라는 점입니다. 이 트리를 **clustered index(PRIMARY)**라고 부릅니다. PRIMARY의 leaf page에는 키뿐 아니라 해당 행의 모든 컬럼 데이터가 통째로 들어 있습니다. 따라서 InnoDB에서 "테이블 풀 스캔(full table scan)"을 수행한다는 것은 PRIMARY B+Tree의 leaf page를 처음부터 끝까지 순차적으로 읽는 동작과 같습니다.

반면 `CREATE INDEX`로 추가하는 **secondary index**는 PRIMARY와 완전히 별개로 유지되는 B+Tree입니다. secondary index의 leaf page에는 전체 행이 아니라 **(인덱스 컬럼 값, PRIMARY KEY 값)** 쌍만 저장됩니다. 저장하는 데이터가 훨씬 작기 때문에 같은 200만 행이라도 전체 page 수가 크게 줄어듭니다. 이 실습의 `orders` 테이블에서 PRIMARY는 560MB(35,840 page)인 반면, secondary index는 39MB에서 54MB(2,468~3,431 page) 수준입니다.

| 구분 | PRIMARY (clustered index) | secondary index |
| --- | --- | --- |
| leaf page에 저장되는 내용 | 행 전체 데이터 (모든 컬럼) | 인덱스 컬럼 값과 PK(`id`) |
| 이 실습에서의 크기 | 35,840 page (560MB) | 2,468~3,431 page (39~54MB) |
| 정렬 순서 | PK(`id`) 오름차순 | 인덱스 컬럼 오름차순, 동률이면 PK(`id`) 오름차순 |
| 인덱스에 없는 컬럼 조회 시 | leaf에 이미 있으므로 추가 탐색 없음 | 찾은 PK로 PRIMARY 트리를 root부터 다시 탐색 |

secondary index로 조건에 맞는 항목을 찾았는데, `SELECT` 절이나 다른 `WHERE` 조건에 그 인덱스에 없는 컬럼이 필요하다면 InnoDB는 얻어 낸 PK 값을 가지고 PRIMARY B+Tree를 root부터 leaf까지 한 번 더 탐색해야 합니다(PK lookup). 조건에 맞는 행이 수천 건 이하로 적을 때는 이 추가 탐색 비용이 크지 않지만, 수십만 행 이상이면 차라리 PRIMARY 전체를 순차 스캔하는 것보다 비싸집니다.

반대로 쿼리에 필요한 모든 컬럼이 secondary index 안에 이미 포함되어 있어 PRIMARY 트리를 전혀 읽지 않아도 되는 경우를 **covering index**라고 합니다. covering index가 적용되면 `EXPLAIN`의 `Extra` 컬럼에 `Using index`가 표시됩니다.

## 관측 도구와 EXPLAIN 읽는 법

이 핸즈온에서는 세 가지 도구를 조합해 쿼리의 내부 동작을 검증합니다. 각 도구는 서로 다른 실행 계층의 정보를 보여 줍니다.

| 도구 | 관측 계층 | 답하는 질문 |
| --- | --- | --- |
| `EXPLAIN` | Optimizer | 어떤 인덱스를 선택했고, 몇 행을 읽을 것으로 추정했는가 |
| `Handler_read_*` | Executor | 실행 엔진이 스토리지 엔진에 실제로 몇 행을 요청했는가 |
| `Innodb_pages_read` | InnoDB | 메모리 캐시에 없어 디스크에서 실제로 몇 page를 읽었는가 |

`EXPLAIN`의 `rows`는 실행 전 **추정치**이고, `Handler_read_*`는 실행 후 **실측치**입니다. 두 값의 차이가 수백 배 이상 벌어진다면 optimizer의 통계 가정이 실제 데이터 분포와 크게 어긋났다는 신호입니다. 시나리오 2에서 이 차이는 추정 2,719행 대 실측 1,993,008행으로 나타납니다.

### EXPLAIN 주요 컬럼

이후 시나리오에서 자주 등장하는 `EXPLAIN` 출력 컬럼의 의미는 다음과 같습니다.

| 컬럼 | 의미 | 시나리오에서 자주 보는 값 |
| --- | --- | --- |
| `type` | 인덱스를 읽는 접근 방식 | `ref`(동등 `=` 조건 탐색), `range`(특정 범위 탐색), `index`(인덱스 전체 순회), `ALL`(PRIMARY 전체 풀 스캔) |
| `possible_keys` | 조건을 처리할 수 있는 후보 인덱스 목록 | `idx_created_at` 등. `NULL`이면 조건에 쓸 후보 인덱스가 없음 |
| `key` | optimizer가 최종 선택한 인덱스 | `PRIMARY`, `idx_created_at` 등. `NULL`이면 인덱스 미사용 |
| `rows` | optimizer가 읽을 것으로 추정한 행 수 | 실제 읽은 행 수와 다를 수 있음 |
| `filtered` | 읽은 행 중 `WHERE` 조건을 통과할 것으로 추정한 비율(%) | `100.00`이면 읽은 행이 모두 조건을 만족한다고 추정 |
| `Extra` | 추가 실행 정보 | `Using index`(covering index), `Using where`(엔진에서 받은 행에 추가 조건 필터링), `Using filesort`(별도 정렬 단계 수행), `Using index condition`(인덱스 단계에서 조건 먼저 필터링), `Using MRR`(PK lookup 전 PK를 정렬해 디스크 I/O 최적화) |

### Handler_read_* 주요 변수

`measure.sh`가 출력하는 `Handler_read_*` 변수는 실행 엔진이 어떤 패턴으로 행을 읽었는지 보여 줍니다.

| 상태 변수 | 의미 |
| --- | --- |
| `Handler_read_first` | 인덱스의 맨 첫 항목을 읽은 횟수. `type: index`로 인덱스 처음부터 순회할 때 증가 |
| `Handler_read_key` | 특정 키 값을 지정해 B+Tree를 탐색한 횟수. 범위 시작점을 찾거나 PK lookup을 할 때 증가 |
| `Handler_read_next` | 키 순서대로 다음 항목을 읽은 횟수. 인덱스 범위 스캔이나 전체 인덱스 스캔에서 주로 증가 |
| `Handler_read_rnd_next` | 인덱스를 쓰지 않고 테이블의 다음 행을 순차적으로 읽은 횟수. 풀 스캔(`type: ALL`)에서 행 수만큼 증가 |

## 참고 문서

1. [MySQL 8.4 Reference Manual: Clustered and Secondary Indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html)
2. [MySQL 8.4 Reference Manual: The Optimizer Cost Model](https://dev.mysql.com/doc/refman/8.4/en/cost-model.html)
3. [MySQL 8.4 Reference Manual: Server Status Variables](https://dev.mysql.com/doc/refman/8.4/en/server-status-variables.html)
4. [MySQL 8.4 Reference Manual: EXPLAIN Output Format](https://dev.mysql.com/doc/refman/8.4/en/explain-output.html)
