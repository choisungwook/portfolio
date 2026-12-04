# 시나리오 1. Parquet 기능 지도

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | S3에 저장한 대용량 테이블을 작게 보관하고 필요한 부분만 읽는 기능 |
| 쓰는 도구 | 없음. 전체 지도와 읽는 순서만 정합니다 |
| 입력 | 주문 이벤트 9개 열 |
| 작업 | 1. 개념 2. 기능 지도 3. 시나리오 순서 |
| 달성할 것 | Parquet의 어떤 구조가 어떤 이득과 손해를 만드는지 시나리오 번호와 함께 안다 |

## Parquet은 열끼리 모아 저장하고 목차를 붙인 파일 형식입니다

Parquet은 프로그래밍 언어의 자료형이 아니라 **테이블을 파일에 배치하는 형식**입니다. 엑셀 시트를 떠올리면, CSV는 시트를 위에서 아래로 한 행씩 읽어 적습니다. Parquet은 시트를 수십만 행 단위로 자른 뒤 그 안에서 A열의 값을 모두 적고, 이어서 B열의 값을 모두 적습니다. 파일 끝에는 어느 열이 몇 번째 바이트에 있고 그 안의 최솟값과 최댓값이 무엇인지 적은 목차를 둡니다.

이 두 가지가 나머지 모든 성질을 만듭니다. 같은 열에는 같은 타입의 비슷한 값이 모이므로 encoding과 압축이 잘 듣습니다. 목차가 있으므로 S3에서 필요한 바이트 구간만 골라 읽을 수 있습니다. 같은 이유로 한 행을 읽거나 고치는 일은 비싸집니다.

오해하기 쉬운 경계는 다음과 같습니다.

- Parquet은 데이터베이스가 아닙니다. 인덱스, 트랜잭션, 행 단위 수정을 제공하지 않습니다. 여러 Parquet 파일에 트랜잭션과 수정을 더하는 일은 Apache Iceberg, Delta Lake 같은 테이블 포맷이 맡습니다.
- Parquet으로 바꾼다고 저절로 작아지지 않습니다. 압축과 encoding을 끈 Parquet은 CSV의 99% 크기였습니다([4-storage-size.md](4-storage-size.md)).
- S3가 쿼리를 실행하지 않습니다. S3는 바이트 구간을 돌려주고, DuckDB, Athena, Spark 같은 엔진이 무엇을 읽을지 정합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| row group | 행을 일정 수로 자른 묶음. 병렬 처리와 건너뛰기의 단위입니다 | 50만 행씩 6개 |
| column chunk | row group 안에서 열 하나가 차지하는 연속된 바이트 | row group 0의 `amount`는 2.6MiB |
| page | column chunk를 나눈 encoding과 압축의 단위 | 이 실습은 page 단위 건너뛰기를 다루지 않습니다 |
| footer | 파일 끝의 metadata. schema, chunk 위치, 통계를 담습니다 | 7,809바이트 |
| encoding | 값의 성질을 이용한 표현 방식 | `DICTIONARY`, `RLE`, `DELTA_BINARY_PACKED` |
| column projection | 쿼리에 나온 열만 읽는 것 | `sum(amount)`에 15.9MiB |
| row group pruning | 통계로 조건에 맞을 수 없는 row group을 건너뛰는 것 | 하루 조건에서 6개 중 1개만 읽음 |

## 시스템이 이 기능을 제공해야 하는 이유

S3의 과금과 속도는 저장한 바이트, 요청 수, 내려받은 바이트로 정해집니다. CSV에서 한 열의 합계를 구하려면 다른 8개 열까지 모두 내려받아 문자열을 숫자로 바꿔야 합니다. 300만 행에서 `sum(amount)`를 구할 때 CSV는 310.9MiB를 읽었고 Parquet은 15.9MiB를 읽었습니다. Athena처럼 스캔한 바이트로 과금하는 엔진에서는 이 차이가 그대로 비용 차이입니다.

## 대안 비교

| 형식 | 배치 | 잘하는 것 | 못하는 것 |
|---|---|---|---|
| CSV, JSON Lines | 행 | 사람이 읽기, 한 줄 append, 어느 도구에서나 열기 | 열 골라 읽기, 타입 보존 |
| CSV.gz | 행 + 파일 전체 압축 | 단순한 보관 | 중간부터 읽기, 한 파일 병렬 처리 |
| Avro | 행 + schema | 메시지 하나씩 쓰기, Kafka 적재 | 열 집계 |
| Parquet, ORC | 열 | 분석 쿼리, 장기 보관 | 행 단위 조회와 수정, 작은 파일 |
| DynamoDB, RDBMS | 행 + 인덱스 | 한 건 조회와 수정 | 대량 스캔 비용 |

## 기능 지도

주문 이벤트를 Parquet으로 S3에 쓰고 DuckDB가 필요한 부분만 읽는 전체 흐름입니다.

```mermaid
flowchart LR
  GEN["events.py 주문 이벤트"] -->|"3. 스트리밍 쓰기"| PQ["events.parquet"]
  GEN --> CSV["events.csv, events.csv.gz"]
  subgraph S3["S3 (AWS Emulator)"]
    PQ
    CSV
    PART["by_date/ 날짜 파티션"]
    SMALL["small/ 1,500개 파일"]
  end
  CSV -->|"3. COPY"| PART
  PQ -->|"2. footer 읽기"| META["row group, 통계"]
  META -->|"5. projection, pruning"| Q["DuckDB 쿼리"]
  SMALL -->|"6. 요청 폭증"| Q
```

| 기능 | 쓰는 도구 | 시나리오 |
|---|---|---|
| 파일 구조 확인 | AWS CLI, `inspect_footer.py` | [2-file-structure.md](2-file-structure.md) |
| 대용량 쓰기와 파티션 | `write_s3.py`, `partition.py` | [3-bulk-write.md](3-bulk-write.md) |
| 용량 감소 원인 | `storage.py` | [4-storage-size.md](4-storage-size.md) |
| 검색 속도 원인 | `query.py` | [5-query-speed.md](5-query-speed.md) |
| 불리한 경우 | `bad_cases.py` | [6-when-not-parquet.md](6-when-not-parquet.md) |

## 시나리오 순서

구조를 먼저 봐야 쓰기 방식, 용량, 속도가 모두 설명되므로 [setup.md](setup.md) 다음에 2번부터 차례로 진행합니다. 2번에서 읽을 객체를 만들기 위해 [3-bulk-write.md](3-bulk-write.md)의 1단계를 먼저 실행합니다. 6번의 손해는 4번과 5번의 이득을 만든 구조에서 나오므로 마지막에 둡니다.

## 참고 문서

1. [Apache Parquet File Format](https://parquet.apache.org/docs/file-format/)
2. [Apache Parquet Encodings](https://parquet.apache.org/docs/file-format/data-pages/encodings/)
