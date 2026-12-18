# 1. 배경 지식: page, 인덱스 크기, optimizer

이후 시나리오에서 나오는 측정값을 이해하려면 세 가지 배경을 알아 두어야 합니다. InnoDB가 데이터를 page 단위로 읽는다는 점, 같은 테이블이라도 인덱스마다 page 수가 크게 다르다는 점, 그리고 어느 인덱스를 읽을지는 optimizer가 쿼리 실행 전에 미리 정한다는 점입니다. 앞으로 살펴볼 세 시나리오의 성능 차이는 모두 **"어느 인덱스의 page를 몇 개 읽었는가"**라는 질문 하나로 설명됩니다.

## 학습 순서와 시나리오 구성

각 시나리오는 같은 `orders` 테이블에서 `USE INDEX`가 성능을 개선하는 경우와 오히려 망치는 경우를 함께 보여 줍니다.

| 학습 주제 | 문서 |
| --- | --- |
| `USE INDEX` 문법, 사용 전후 성능 차이, 조건이 바뀌었을 때 남은 hint의 손해, 인덱스 이름 변경 시 오류 | [2. USE INDEX 문법과 사용 전후 비교](./2-use-index-hint.md) |
| `COUNT(*)`에 `USE INDEX`를 붙이는 의미와 잘못 붙였을 때의 손해 | [3. COUNT(*)와 USE INDEX](./3-count-use-index.md) |
| 앞선 시나리오의 결과를 읽은 page 수 기준으로 나란히 재생 | [4. 시각화 자료로 읽은 page 비교하기](./4-visualization.md) |

## page와 buffer pool

InnoDB는 디스크와 메모리 사이에서 데이터를 행 단위가 아니라 **16KB 크기의 page 단위**로 읽습니다. 한 행만 필요하더라도 그 행이 속한 page 전체를 읽어야 하므로, 쿼리 비용은 "몇 행을 읽었는가"보다 "몇 page를 읽었는가"에 더 크게 좌우됩니다.

읽은 page는 메모리 캐시인 **buffer pool**에 올라가고, 같은 page를 다시 요청하면 디스크를 거치지 않습니다. 이 실습은 buffer pool을 256MB(16,384 page)로 제한해 테이블 본체(560MB)가 메모리에 다 들어가지 않게 구성했습니다. 덕분에 테이블 전체를 읽는 쿼리는 반복 실행해도 디스크 읽기가 계속 발생하고, 인덱스 선택의 차이가 실행 시간으로 뚜렷하게 드러납니다.

## PRIMARY와 secondary index의 크기 차이

InnoDB는 모든 인덱스를 **B+Tree**로 관리합니다. B+Tree는 root page에서 출발해 가장 아래층의 **leaf page**에 도달하는 정렬된 트리 구조입니다. leaf page끼리는 서로 연결되어 있어 시작 지점만 찾으면 그 뒤의 범위를 순서대로 읽어 나갈 수 있습니다.

InnoDB 테이블의 데이터 자체가 기본 키(`id`) 순서로 정렬된 하나의 B+Tree로 저장되며, 이것을 **PRIMARY(clustered index)**라고 부릅니다. PRIMARY의 leaf page에는 행의 모든 컬럼이 들어 있습니다. 따라서 "테이블 풀 스캔"은 PRIMARY의 leaf page를 처음부터 끝까지 읽는 동작과 같습니다.

`CREATE INDEX`로 만드는 **secondary index**는 PRIMARY와 별도로 유지되는 B+Tree이며, leaf page에는 **(인덱스 컬럼 값, `id`)** 쌍만 저장됩니다. 각 항목의 크기가 작으므로 같은 200만 행이라도 page 수가 훨씬 적습니다.

| 인덱스 | leaf에 저장되는 내용 | 전체 page | 크기 |
| --- | --- | --- | --- |
| PRIMARY | 행 전체 (`id`, `customer_id`, `status`, `amount`, `created_at`, `memo`) | 35,840 | 560MB |
| `idx_created_at` | `created_at`, `id` | 2,661 | 42MB |
| `idx_customer` | `customer_id`, `id` | 2,468 | 39MB |
| `idx_status` | `status`, `id` | 2,725 | 43MB |
| `idx_status_created` | `status`, `created_at`, `id` | 3,431 | 54MB |

secondary index로 조건에 맞는 항목을 찾았는데 그 인덱스에 없는 컬럼(`amount` 등)이 필요하면, InnoDB는 찾은 `id`로 PRIMARY를 root부터 다시 탐색합니다. 이것을 **PK lookup**이라고 합니다. 대상 행이 수천 건이면 이 추가 탐색의 부담이 작지만, 수십만 건을 넘으면 PRIMARY 전체를 순서대로 읽는 편이 오히려 비용이 덜 듭니다. 반대로 필요한 컬럼이 모두 secondary index 안에 있어 PRIMARY를 전혀 읽지 않는 경우를 **covering index**라고 합니다.

## optimizer와 USE INDEX의 관계

MySQL은 쿼리를 실행하기 전에 **optimizer**가 어느 인덱스를 쓸지 고르고, 실행 중에는 그 계획을 바꾸지 않습니다. optimizer는 실제 데이터를 미리 읽어 보지 않고 통계로 비용을 추정하기 때문에, "조건에 맞는 행이 테이블 끝에 몰려 있다" 같은 분포를 모른 채 비효율적인 인덱스를 고를 수 있습니다. `USE INDEX`는 optimizer가 고를 수 있는 후보를 줄일 뿐 최종 결정은 여전히 optimizer가 내리므로, hint를 붙여도 풀 스캔 쪽이 비용이 덜 든다고 판단하면 지정한 인덱스를 쓰지 않습니다.

## 관측 도구와 EXPLAIN 읽는 법

이 핸즈온은 세 가지 도구로 쿼리 동작을 확인합니다.

| 도구 | 답하는 질문 |
| --- | --- |
| `EXPLAIN` | optimizer가 어떤 인덱스를 골랐고, 몇 행을 읽을 것으로 추정했는가 |
| `Handler_read_*` | 실행 엔진이 실제로 몇 행을 요청했는가 |
| `Innodb_pages_read` (`measure.sh`의 `disk_reads`) | 디스크에서 실제로 몇 page를 읽었는가 |

`EXPLAIN`의 `rows`는 실행 전 추정치이고 `Handler_read_*`는 실행 후 실측치입니다. 두 값이 수백 배 이상 벌어지면 optimizer의 추정이 실제 데이터와 크게 어긋났다는 신호입니다.

### EXPLAIN 주요 컬럼

시나리오에서 자주 보는 `EXPLAIN` 컬럼의 의미입니다.

| 컬럼 | 의미 | 시나리오에서 자주 보는 값 |
| --- | --- | --- |
| `type` | 인덱스를 읽는 방식 | `ref`(동등 조건 탐색), `range`(범위 탐색), `index`(인덱스 전체 순회), `ALL`(PRIMARY 풀 스캔) |
| `possible_keys` | 조건을 처리할 수 있는 후보 인덱스 | `NULL`이면 조건에 쓸 인덱스가 없음 |
| `key` | 최종 선택한 인덱스 | `NULL`이면 인덱스 미사용 |
| `rows` | 읽을 것으로 추정한 행 수 | 실제 읽은 행 수와 다를 수 있음 |
| `Extra` | 추가 실행 정보 | `Using index`(covering index), `Using where`(읽은 행에 조건 필터링), `Using filesort`(별도 정렬) |

### Handler_read_* 주요 변수

`measure.sh`가 출력하는 `Handler_read_*` 변수는 행을 어떤 패턴으로 읽었는지 보여 줍니다.

| 상태 변수 | 의미 |
| --- | --- |
| `Handler_read_first` | 인덱스의 첫 항목에서 순회를 시작한 횟수 |
| `Handler_read_key` | 특정 키로 B+Tree를 탐색한 횟수. 범위 시작점 찾기와 PK lookup에서 증가 |
| `Handler_read_next` | 인덱스 순서대로 다음 항목을 읽은 횟수 |
| `Handler_read_rnd_next` | 인덱스 없이 테이블의 다음 행을 읽은 횟수. 풀 스캔(`type: ALL`)에서 행 수만큼 증가 |

## 참고 문서

1. [MySQL 8.4 Reference Manual: Clustered and Secondary Indexes](https://dev.mysql.com/doc/refman/8.4/en/innodb-index-types.html)
2. [MySQL 8.4 Reference Manual: Server Status Variables](https://dev.mysql.com/doc/refman/8.4/en/server-status-variables.html)
3. [MySQL 8.4 Reference Manual: EXPLAIN Output Format](https://dev.mysql.com/doc/refman/8.4/en/explain-output.html)
