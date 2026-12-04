# 시나리오 6. Parquet을 쓰면 오히려 안 좋은 경우

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Parquet의 구조가 손해로 바뀌는 조건 |
| 쓰는 도구 | [bad_cases.py](../lab/bad_cases.py), 지연 주입 컨테이너 |
| 입력 | `events.parquet`과 경우마다 만든 작은 데이터 |
| 작업 | 1 작은 데이터 2 끊긴 파일 3 압축된 데이터 4 한 건 조회 5 넓은 테이블 6 한 건 수정 7 작은 파일 |
| 달성할 것 | 각 손해가 Parquet의 어느 구조에서 나오는지 알고 대안을 고른다 |

## 이득을 만든 구조가 그대로 손해를 만듭니다

| 구조 | 얻는 것 | 잃는 것 | 실습 |
|---|---|---|---|
| 파일 끝의 footer | 읽을 구간을 미리 앎 | 작은 파일에서 본문보다 큼, 끊기면 전부 못 읽음, 열이 많으면 footer 자체가 큼 | 1, 2, 5, 7 |
| 열 배치 | 열만 읽기, 압축 | 한 행을 읽으려면 열마다 구간을 읽음 | 4 |
| 큰 row group과 압축 | 적은 GET, 높은 압축률 | 한 행을 고치려면 다시 씀 | 6 |
| encoding | 반복과 차이를 줄임 | 무작위 값에서는 이득이 없음 | 3 |

`SELECT *`처럼 모든 열을 읽는 경우는 [5-query-speed.md](5-query-speed.md)의 5번 쿼리에서 확인했습니다. 이 경우는 손해라기보다 이득이 작아지는 경우입니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| small file problem | 작은 객체가 많아 요청과 metadata가 본문을 압도하는 상태 | 1,500개, GET 3,003번 |
| compaction | 작은 파일을 큰 파일로 다시 쓰는 작업 | 1,500개 → 1개 |
| point lookup | 키 하나로 한 건을 찾는 조회 | `order_id = 1234567` |
| write amplification | 바꾼 양보다 많이 쓰는 비율 | 한 건 수정에 102.6MiB |

## 시스템이 이 경계를 알려 줘야 하는 이유

Parquet은 분석용으로 기본값처럼 쓰이므로, 손해는 형식을 고를 때가 아니라 쓰는 방식을 바꿀 때 나타납니다. 5분마다 들어온 이벤트를 그대로 Parquet 파일로 떨구거나, API 서버가 S3의 Parquet에서 한 건을 찾게 만들면 시나리오 5의 장점은 남지 않습니다.

## 대안 비교

| 하려는 일 | Parquet에서 생기는 일 | 먼저 검토할 대안 |
|---|---|---|
| 수십 행짜리 설정, 리포트 | footer가 본문보다 큼 | CSV, JSON |
| 이벤트를 하나씩 계속 append | 닫기 전에는 읽을 수 없음 | JSON Lines, Avro로 받고 주기적으로 변환 |
| 이미지, 영상, 압축된 blob | 줄지 않음 | S3 객체 + Parquet에는 key만 |
| 키로 한 건 조회 | 수십 MiB를 읽음 | DynamoDB, RDBMS |
| 행 단위 수정과 삭제 | 파일 다시 쓰기 | RDBMS, Iceberg의 merge-on-read |
| 열 수천 개에서 몇 개 읽기 | footer를 다 읽음 | 열 묶음별 파일, 긴(long) 형식 |
| 분 단위로 쌓이는 작은 배치 | GET 폭증 | 버퍼링, compaction |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `bad_cases.py` | 경우 하나를 하위 명령 하나로 실행합니다 |
| `latency` 컨테이너 | `tc netem`으로 emulator의 응답을 30ms 늦춥니다 |

## 흐름

Parquet을 고르기 전에 확인하는 순서입니다.

```mermaid
flowchart TD
  A{"한 번 쓰고 여러 번 읽는가"} -->|"아니오, 자주 수정"| DB["RDBMS, DynamoDB, Iceberg"]
  A -->|"예"| B{"일부 열과 범위를 집계하는가"}
  B -->|"아니오, 키로 한 건"| KV["DynamoDB, RDBMS"]
  B -->|"예"| C{"파일 하나가 충분히 큰가"}
  C -->|"아니오"| BUF["모아서 쓰기, compaction"]
  C -->|"예"| P["Parquet"]
  BUF --> P
```

## 실습

`lab/`에서 실행합니다. 1~3단계는 S3를 쓰지 않습니다.

### 1. 행이 적은 데이터

같은 행을 CSV와 zstd Parquet으로 써서 크기를 비교합니다.

```bash
uv run bad_cases.py tiny
```

```text
     1 rows  csv      201 B  parquet     3029 B
    10 rows  csv     1124 B  parquet     3554 B
   100 rows  csv    10382 B  parquet     7335 B
  1000 rows  csv   104066 B  parquet    43392 B
 10000 rows  csv  1049286 B  parquet   422319 B
```

10행까지는 Parquet이 3~15배 큽니다. 열 9개의 footer와 page header, 사전이 행 수와 관계없이 들어가기 때문입니다. 이 데이터에서는 10행과 100행 사이에서 뒤집혔습니다.

### 2. 쓰다가 끊긴 파일

10만 행 파일의 앞 절반만 남기고 읽습니다. CSV는 마지막으로 완성된 줄까지 남겼습니다.

```bash
uv run bad_cases.py truncated
```

```text
half.csv: readable rows 50053
half.parquet: Parquet magic bytes not found in footer. Either the file is corrupted or this is
```

CSV는 5만 행을 건졌고 Parquet은 한 행도 읽지 못했습니다. 데이터 절반은 그대로 있지만 footer가 없어 위치를 모릅니다. 로그처럼 계속 덧붙이다가 언제든 죽을 수 있는 쓰기에는 JSON Lines나 Avro로 먼저 받습니다. S3 멀티파트에서는 [3-bulk-write.md](3-bulk-write.md)의 7단계처럼 객체 자체가 생기지 않으므로 같은 손실이 "객체 없음"으로 나타납니다.

### 3. 이미 압축됐거나 무작위인 데이터

JPEG처럼 더 줄지 않는 64KiB 바이트 1,000개와 float32 800만 개를 씁니다.

```bash
uv run bad_cases.py random
```

```text
jpeg-like blobs    raw 62.5 MiB  none  dictionary=True   62.5 MiB
jpeg-like blobs    raw 62.5 MiB  none  dictionary=False  62.5 MiB
jpeg-like blobs    raw 62.5 MiB  zstd  dictionary=False  62.5 MiB
float32 embedding  raw 30.5 MiB  none  dictionary=True   34.9 MiB
float32 embedding  raw 30.5 MiB  none  dictionary=False  30.5 MiB
float32 embedding  raw 30.5 MiB  zstd  dictionary=False  28.2 MiB
```

blob은 어떤 설정에서도 줄지 않았습니다. embedding은 pyarrow 기본값인 dictionary를 켜 두면 원본보다 14% 커졌고, 끄고 zstd를 켜도 8%만 줄었습니다. embedding을 Parquet에 둔다면 그 열의 dictionary를 끕니다. 이미지는 S3 객체로 두고 Parquet에는 key와 속성만 넣는 편이 낫습니다.

### 4. 한 건 조회

주문 한 건을 Parquet에서 `SELECT *`로 찾는 경우와 주문마다 JSON 객체를 둔 경우를 비교합니다.

```bash
uv run bad_cases.py lookup
```

```text
parquet  GET 11   17612.8 KiB   165.7 ms  row groups 1 / 6
json     GET 1       0.2 KiB     2.0 ms
```

`order_id`는 정렬돼 있어 pruning이 가장 잘 듣는 조건입니다. row group 하나만 읽었는데도 한 건을 얻으려고 17.2MiB를 받았습니다. row group이 읽기의 최소 단위에 가깝기 때문입니다. 7단계의 30ms 지연을 켠 상태에서는 1,464ms와 39ms였습니다.

### 5. 열이 아주 많은 테이블

열 5,000개, 1,000행 테이블에서 열 하나를 읽습니다. 같은 데이터를 row group 1개와 10개로 나눠 씁니다.

```bash
uv run bad_cases.py wide
```

```text
row groups  1  footer 0.92 MiB  one column reads 0.99 MiB, data itself 7.8 KiB
row groups 10  footer 5.70 MiB  one column reads 5.70 MiB, data itself 7.8 KiB
```

원하는 값은 7.8KiB인데 footer를 받느라 각각 0.99MiB와 5.70MiB를 읽었습니다. footer는 열 수 × row group 수만큼 항목이 있어 row group을 10개로 나누자 6배가 됐습니다. 넓은 feature 테이블은 함께 읽는 열끼리 파일을 나누고 row group을 크게 잡습니다.

### 6. 한 건 수정

주문 한 건의 `status`만 `REFUNDED`로 바꿉니다. S3 객체는 일부를 고칠 수 없으므로 전체를 읽어 다시 씁니다.

```bash
uv run bad_cases.py update
aws s3 rm s3://parquet-lab/updated.parquet
aws s3 rm s3://parquet-lab/wide-1.parquet
aws s3 rm s3://parquet-lab/wide-10.parquet
```

```text
changed rows 1, rewritten 102.6 MiB, 1.9s
```

바뀐 행은 하나이고 다시 올린 양은 102.6MiB입니다. CSV 객체도 통째로 다시 써야 하는 점은 같습니다. 차이는 DB나 주문별 객체와의 비교에서 나옵니다. 주문별 JSON이었다면 수백 바이트 `PutObject` 한 번입니다. 수정이 섞인 분석 테이블은 바뀐 행을 별도 파일에 적는 Iceberg나 Delta Lake를 검토합니다.

### 7. 작은 파일 1,500개

같은 300만 행을 2,000행짜리 Parquet 1,500개로 나눠 올리고 `amount` 합계를 구합니다. 첫 실행은 업로드까지 하므로 시간이 더 걸립니다.

```bash
uv run bad_cases.py small-files
```

```text
events.parquet   GET    13    15.9 MiB    0.15s  (3000000, 119970835610.0)
small/*.parquet  GET  3003    40.7 MiB    0.48s  (3000000, 119970835610.0)
small/ total 118.5 MiB
```

![객체 하나에는 GET 13번, 객체 1,500개에는 GET 3,003번이 나가는 비교](../imgs/haru-small-files.png)

결과는 같지만 GET은 231배입니다. 파일마다 footer와 `amount` chunk를 읽어 두 번씩 요청하고, 나머지는 목록 조회로 보입니다. 읽은 양은 2.6배, 저장량은 102.6MiB에서 118.5MiB로 15% 늘었습니다. 사전과 통계를 2,000행마다 다시 적기 때문입니다.

emulator는 지연이 없어 시간 차이가 작으므로 30ms를 넣고 다시 잽니다. workspace 루트에서 지연을 켜고 `lab/`에서 실행합니다.

```bash
(cd .. && docker compose --profile latency up -d latency && sleep 10)
uv run bad_cases.py small-files
(cd .. && docker compose --profile latency rm -sf latency)
```

```text
events.parquet   GET    13    15.9 MiB    1.18s  (3000000, 119970835610.0)
small/*.parquet  GET  3003    40.7 MiB    4.04s  (3000000, 119970835610.0)
small/ total 118.5 MiB
```

1.18초와 4.04초입니다. 요청이 231배인데 시간은 3.4배에 그친 것은 DuckDB가 여러 파일을 병렬로 요청하기 때문입니다. 병렬도는 시간을 가려 줄 뿐 요청 요금은 줄이지 않습니다. GET은 요청 수로 과금되므로 이 쿼리의 요청 비용은 231배입니다.

## 부록. 실무에서 얻는 것

가장 자주 만나는 손해는 7번입니다. 스트림 적재 도구의 버퍼 시간을 짧게 잡거나, 날짜·시간·고객처럼 파티션 열을 여러 개 겹치면 파일이 저절로 잘게 쪼개집니다. 적재 주기를 늘릴 수 없다면 작은 파일로 먼저 받고, 주기적으로 compaction을 돌리는 두 단계로 나눕니다. Iceberg, Delta Lake와 S3 Tables는 이 작업을 관리 기능으로 제공합니다.

4번과 6번은 저장소를 하나로 합치려 할 때 나옵니다. 서비스가 쓰는 원본은 DB에 두고 분석용 사본을 Parquet으로 두는 편이 두 쪽 모두 단순해집니다. 다만 하루에 몇 번뿐인 조회라면 1초를 감수하고 Parquet 하나로 끝내는 선택도 맞을 수 있습니다.

## 참고 문서

1. [Optimizing Amazon S3 performance](https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance.html)
2. [Apache Iceberg Maintenance](https://iceberg.apache.org/docs/latest/maintenance/)
