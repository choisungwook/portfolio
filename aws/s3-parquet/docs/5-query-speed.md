# 시나리오 5. 검색이 빨라지는 이유

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 쿼리에 필요한 열과 row group만 S3에서 읽는 기능 |
| 쓰는 도구 | [query.py](../lab/query.py)(DuckDB) |
| 입력 | `events.csv`, `events.csv.gz`, `events.parquet`, 순서를 섞은 `shuffled.parquet` |
| 작업 | 1 다섯 쿼리 실행 2 쿼리별 해석 |
| 달성할 것 | 시간 차이를 GET 수와 전송 바이트로 설명하고, 이득이 사라지는 조건을 안다 |

## 빨라지는 것은 계산이 아니라 읽지 않는 양입니다

도서관에서 책을 찾을 때 모든 책을 펴 보는 대신 서가 안내판을 보는 것과 같습니다. 엔진은 쿼리에서 두 가지를 뽑습니다. 어떤 열이 나오는지와 어떤 조건이 붙었는지입니다. 열은 column projection으로, 조건은 row group pruning으로 읽을 구간을 줄입니다.

![CSV는 모든 열을 읽고 Parquet은 amount 열만 읽는 비교](../imgs/haru-column-read.png)

하루 합계를 구할 때 DuckDB와 S3가 주고받는 요청입니다. footer의 min과 max를 본 뒤 6개 row group 중 5개는 요청하지 않습니다.

![DuckDB가 footer를 받은 뒤 필요한 chunk만 GET하는 순서](../imgs/haru-range-get.png)

pruning은 "이 row group에는 절대 없다"를 증명하는 기능입니다. "여기에 있다"를 알려 주는 인덱스가 아니므로 값의 범위가 겹치면 아무것도 건너뛰지 못합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| predicate pushdown | 조건을 파일 읽기 단계로 내려보내는 것 | `event_time` 하루 조건 |
| GET | S3 `GetObject` 요청 수. 요청마다 요금과 지연이 붙습니다 | 하루 합계 4번 |
| MiB | DuckDB가 HTTP로 받은 양 | 하루 합계 3.9MiB |
| row groups | 읽은 row group / 전체 | `1 / 6` |

## 시스템이 이 기능을 제공해야 하는 이유

S3는 저장과 계산이 떨어져 있어 쿼리마다 데이터를 네트워크로 옮깁니다. 옮기는 양이 시간과 비용을 정합니다. S3 안에서 거르던 S3 Select는 신규 고객에게 더 이상 제공되지 않으므로, 읽는 쪽이 필요한 구간을 골라내는 형식이 더 중요해졌습니다.

## 대안 비교

| 방식 | 줄이는 것 | 준비 비용 |
|---|---|---|
| CSV 전체 스캔 | 없음 | 없음 |
| 날짜 파티션 | 파일 목록 단계에서 파일 | key 설계 ([3-bulk-write.md](3-bulk-write.md) 6단계) |
| Parquet projection | 열 | 형식 변환 |
| Parquet row group pruning | 행 묶음 | 정렬 |
| Bloom filter | 등호 조건의 행 묶음 | 파일 크기 증가. 이 실습에서 다루지 않음 |
| DB 인덱스 | 행 | 별도 저장소 운영 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| DuckDB `httpfs` | footer와 chunk를 Range GET으로 읽습니다 |
| `run_query` | 실행 3번의 중앙값 시간과 `EXPLAIN ANALYZE`의 HTTP 통계를 모읍니다. 실행마다 새 연결을 열고 외부 파일 캐시를 끕니다 ([common.py](../lab/common.py)) |
| `compare` | 네 파일의 결과값이 같지 않으면 멈춥니다 |

## 흐름

쿼리 하나가 읽을 구간을 정하는 순서입니다.

```mermaid
flowchart LR
  Q["SQL"] --> F["footer GET"]
  F --> RG{"조건과 min/max가 겹치는가"}
  RG -->|"아니오"| SKIP["건너뜀"]
  RG -->|"예"| COL["SQL에 나온 열의 chunk만 GET"]
  COL --> DEC["압축 해제, 계산"]
```

## 실습

[3-bulk-write.md](3-bulk-write.md)의 1단계에서 만든 객체를 사용합니다. `lab/`에서 실행합니다.

### 1. 다섯 쿼리를 네 파일에 실행

[query.py](../lab/query.py)는 먼저 `events.parquet`을 무작위 UUID인 `session_id` 순서로 다시 써 `shuffled.parquet`을 만듭니다. 행은 같고 시간 순서만 사라집니다. 전체 실행에 1~2분 걸립니다.

```bash
uv run query.py
```

```text
query          file                GET      MiB     sec  row groups
1 count        events.csv          164    310.9    2.65  -
1 count        events.csv.gz        74    142.1    1.87  -
1 count        events.parquet        1      0.1    0.06  -
1 count        shuffled.parquet      1      0.1    0.06  -
  -> (3000000,)
2 one column   events.csv          164    310.9    3.22  -
2 one column   events.csv.gz        74    142.1    2.01  -
2 one column   events.parquet       13     15.9    0.16  6 / 6
2 one column   shuffled.parquet     13     15.9    0.16  6 / 6
  -> (119970835610.0,)
3 one day      events.csv          164    310.9    2.62  -
3 one day      events.csv.gz        74    142.1    1.81  -
3 one day      events.parquet        4      3.9    0.09  1 / 6
3 one day      shuffled.parquet     25     32.6    0.25  6 / 6
  -> (100000, 3995872971.0)
4 user_id      events.csv          164    310.9    2.62  -
4 user_id      events.csv.gz        74    142.1    1.88  -
4 user_id      events.parquet       19     27.5    0.21  6 / 6
4 user_id      shuffled.parquet     19     27.5    0.21  6 / 6
  -> (4, 213677.0)
5 all columns  events.csv          180    341.4    2.68  -
5 all columns  events.csv.gz        74    142.1    1.92  -
5 all columns  events.parquet       55    102.7    0.71  6 / 6
5 all columns  shuffled.parquet     61    114.6    0.78  6 / 6
  -> (3000000, 4499998500000, '2026-11-30 23:59:59.7', 'DE', 'CANCELLED', 457898226, 9000906, 119970835610.0, 1499698315398, 'fffff7c9-389c-4cb2-dd17-7ceae564919c')
```

`->` 줄은 네 파일이 똑같이 돌려준 결과입니다. CSV의 MiB가 파일 크기 308.1보다 큰 것은 DuckDB가 CSV 구간을 겹쳐 읽기 때문이며, 실행에 따라 310.9에서 371.9 사이로 달랐습니다. CSV.gz도 실제 파일 126.1MiB보다 많은 142.1MiB를 받았습니다. 시간은 지연이 없는 emulator에서 잰 값이므로 실제 S3의 시간으로 읽지 않고, GET과 MiB를 비교 기준으로 삼습니다.

### 2. 쿼리별 해석

- **1 count**: 행 수는 footer에 있으므로 GET 한 번에 끝납니다.
- **2 one column**: `amount` 열만 읽어 310.9MiB가 15.9MiB로 줄었습니다. 시나리오 4에서 본 `amount` 열의 크기 15.87MiB와 맞습니다. 순서를 섞은 파일도 같으므로 projection은 정렬과 무관합니다.
- **3 one day**: 정렬된 파일은 row group 1개만, 섞은 파일은 6개 모두 읽었습니다. 3.9MiB와 32.6MiB, 8배 차이입니다. 형식과 열과 조건이 모두 같고 행 순서만 달랐으므로 차이는 pruning에서 나왔습니다.
- **4 user_id**: 조건이 있어도 두 파일 모두 6개를 다 읽었습니다. 시나리오 2에서 본 것처럼 모든 row group의 `user_id` 범위가 1~100만이기 때문입니다. 결과가 4행이어도 27.5MiB를 읽습니다.
- **5 all columns**: 9개 열을 모두 쓰면 projection의 이득이 없어 파일 전체인 102.7MiB를 읽습니다. CSV보다 빠른 이유는 압축과 이미 이진 타입이라는 점뿐이고, CSV.gz와의 전송량 차이는 28%로 줄었습니다.

## 부록. 실무에서 얻는 것

Parquet으로 바꿨는데 빨라지지 않으면 세 가지를 순서대로 봅니다. 먼저 `SELECT *`인지, 다음으로 조건 열이 정렬 키와 같은지, 마지막으로 파일 크기가 적당한지입니다. 이 실습에서 2번의 이득은 형식만 바꿔도 생겼지만 3번의 이득은 정렬까지 해야 생겼습니다.

정렬 키는 하나만 강하게 듣습니다. 시간과 사용자로 모두 빠르게 찾아야 한다면 사용자 순서로 정렬한 사본을 하나 더 두거나, Z-order를 지원하는 테이블 포맷을 쓰거나, 사용자 조회를 DB로 옮기는 선택지가 있습니다.

## 참고 문서

1. [DuckDB Querying Parquet Files](https://duckdb.org/docs/stable/data/parquet/overview)
2. [Amazon S3 Select availability](https://docs.aws.amazon.com/AmazonS3/latest/userguide/selecting-content-from-objects.html)
