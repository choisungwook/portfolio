# 시나리오 3. S3에 대용량 Parquet 쓰기

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 메모리보다 큰 테이블을 일정한 메모리로 S3 객체 하나에 쓰는 기능 |
| 쓰는 도구 | [write_s3.py](../lab/write_s3.py)(pyarrow), [partition.py](../lab/partition.py)(DuckDB), AWS CLI |
| 입력 | 배치 50만 행씩 최대 1,000만 행 |
| 작업 | 1 실습 데이터 2 스트리밍 3 한 번에 쓰기 4 part 확인 5 공간 확보 6 날짜 파티션 7 쓰기 중단 8 lifecycle |
| 달성할 것 | 행 수가 10배여도 메모리가 늘지 않는 쓰기와 실패했을 때 남는 것을 확인한다 |

## 대용량 쓰기는 row group과 part라는 두 묶음을 흘려보내는 일입니다

컨베이어 벨트에 비유하면 배치 하나가 상자 하나입니다. Writer는 상자가 올 때마다 row group으로 encoding하고 압축해 내보내고, 그 배치를 메모리에서 버립니다. S3 쪽에서는 나온 바이트를 10MiB씩 모아 part로 올립니다. row group과 part의 경계는 서로 맞을 필요가 없습니다.

![배치가 row group으로, 다시 part로 올라가고 Complete 뒤에 객체가 보이는 흐름](../imgs/haru-streaming-write.png)

메모리에 남는 것은 배치 하나, 아직 올리지 않은 part, footer에 적을 metadata입니다. 전체 행 수와 관계없습니다. 이 기능은 쓰는 쪽의 메모리를 일정하게 만들 뿐, 완성된 객체에 행을 덧붙이는 기능은 아닙니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| 멀티파트 업로드 | 객체를 part로 나눠 올리고 `CompleteMultipartUpload`로 합치는 S3 API | part 35개 |
| part | 5MiB~5GiB 조각. 마지막 part에는 최소 크기가 없고 한 객체에 10,000개까지입니다 | pyarrow의 10MiB |
| RSS | 프로세스가 실제로 쓰는 메모리 | 스트리밍 482MiB |
| Hive 파티션 | 열 값을 key 경로에 넣어 나누는 방식 | `event_date=2026-11-10/` |

## 시스템이 이 기능을 제공해야 하는 이유

가장 흔한 첫 구현은 DataFrame에 전부 모은 뒤 `to_parquet`을 호출하는 것입니다. 데이터가 커지면 쓰는 서버의 메모리가 먼저 부족해집니다. 이 실습에서 1,000만 행을 모아 쓰자 최대 메모리가 1,284MiB였고, 배치로 흘려보내자 482MiB였습니다. 멀티파트가 없다면 실패했을 때 처음부터 다시 올려야 하고, 단일 `PutObject`의 크기 한도도 만납니다.

## 대안 비교

| 방식 | 메모리 | 로컬 디스크 | 알맞은 경우 |
|---|---|---|---|
| DataFrame에 모아 한 번에 쓰기 | 데이터에 비례 | 없음 | 메모리에 여유 있게 들어가는 데이터 |
| 로컬 파일에 쓰고 `aws s3 cp` | 일정 | 파일 크기만큼 | 업로드만 다시 시도하고 싶을 때 |
| `ParquetWriter`로 S3에 스트리밍 | 일정 | 없음 | 프로그램이 만드는 데이터, 단일 노드 배치 |
| DuckDB `COPY ... TO 's3://'` | 엔진이 관리 | 정렬이 넘치면 임시 파일 | 이미 S3에 있는 CSV 변환 |
| Spark, Glue, Athena CTAS | 분산 | 없음 | 한 서버로 감당하지 못하는 양 |
| Amazon Data Firehose | 관리형 | 없음 | 스트림을 모아 주기적으로 적재 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `events.batches` | 50만 행 배치를 하나씩 내놓습니다 |
| `pq.ParquetWriter` | 배치를 row group으로 바꾸고 `close`에서 footer를 씁니다 |
| `S3FileSystem` | 나온 바이트를 멀티파트 업로드로 올립니다 |
| S3 lifecycle | 끝나지 않은 업로드를 정해진 날 뒤에 지웁니다 |

## 흐름

Writer가 배치를 받아 S3 객체를 완성하기까지의 요청 순서입니다.

```mermaid
sequenceDiagram
  participant G as events.batches
  participant W as ParquetWriter
  participant S as S3
  W->>S: CreateMultipartUpload
  loop 배치마다
    G->>W: 50만 행
    W->>S: UploadPart (10MiB가 찰 때마다)
  end
  W->>S: UploadPart (footer 포함)
  W->>S: CompleteMultipartUpload
  Note over S: 이때 객체가 보이기 시작
```

## 실습

[setup.md](setup.md)의 연결을 마친 셸의 `lab/`에서 실행합니다.

### 1. 실습 데이터 300만 행 생성

이후 시나리오가 비교할 객체 세 개를 만듭니다. 인자는 쓰는 방식, 행 수, key입니다.

```bash
uv run write_s3.py parquet 3000000 events.parquet
uv run write_s3.py csv 3000000 events.csv
uv run write_s3.py csv 3000000 events.csv.gz
```

```text
events.parquet: 102.6 MiB, ETag "9be36279e3d37905af344909179aa9ab-11", 2.4s, peak RSS 479 MiB
events.csv: 308.1 MiB, ETag "488f0894f3b3e7d334bebabb6fa7993c-31", 2.4s, peak RSS 479 MiB
events.csv.gz: 126.1 MiB, ETag "5518b0ce3d8070c3a646cc36bc38735c-13", 13.5s, peak RSS 446 MiB
```

데이터는 seed가 고정돼 크기가 같고 시간과 메모리는 달라집니다. ETag 끝의 `-11`은 part 11개로 올라갔다는 표시입니다.

### 2. 스트리밍 쓰기의 메모리 확인

행을 10배로 늘려도 최대 메모리가 거의 같은지 봅니다. [write_parquet](../lab/write_s3.py)은 배치를 `write_batch`로 넘기고 참조를 남기지 않습니다.

```bash
uv run write_s3.py parquet 1000000 events-10m.parquet
uv run write_s3.py parquet 10000000 events-10m.parquet
```

```text
events-10m.parquet: 34.3 MiB, ETag "bb8df201672b0f06a662158e1bdd0180-4", 1.1s, peak RSS 402 MiB
events-10m.parquet: 341.7 MiB, ETag "48cc388913e8086f9f2438db0b656839-35", 8.4s, peak RSS 482 MiB
```

행은 10배, 객체는 10배가 됐지만 메모리는 402MiB에서 482MiB로 늘었습니다. 배치 하나를 만들고 encoding하는 비용이 대부분이고 행 수에 비례하는 부분이 없기 때문입니다.

### 3. 모아서 한 번에 쓴 경우와 비교

같은 1,000만 행을 `pa.Table`에 모두 모은 뒤 씁니다.

```bash
uv run write_s3.py collect 10000000 events-10m.parquet
```

```text
events-10m.parquet: 341.7 MiB, ETag "48cc388913e8086f9f2438db0b656839-35", 8.8s, peak RSS 1284 MiB
```

ETag까지 같으므로 만들어진 객체는 바이트 단위로 같습니다. 걸린 시간도 비슷하고 메모리만 2.7배입니다.

### 4. GetObjectAttributes로 part 수 확인

`GetObjectAttributes`는 완성된 객체의 크기와 part 수를 돌려줍니다.

```bash
aws s3api get-object-attributes --bucket parquet-lab --key events-10m.parquet \
  --object-attributes ObjectParts ObjectSize --query '{size:ObjectSize,parts:ObjectParts.TotalPartsCount}'
```

```text
{
    "size": 358290033,
    "parts": 35
}
```

358,290,033바이트를 10MiB로 나누면 34.2개이므로 35개입니다. part 크기를 10MiB로 고정하면 10,000개 한도에 약 97.7GiB에서 닿습니다. 객체 하나를 그보다 크게 만들 일이 있으면 part 크기를 키워야 하지만, 실무에서는 병렬로 읽기 위해 파일을 수백 MiB 단위로 나누는 경우가 더 많습니다.

### 5. 1,000만 행 객체 삭제

emulator의 1GiB 한도를 비웁니다([setup.md](setup.md)).

```bash
aws s3 rm s3://parquet-lab/events-10m.parquet
```

```text
delete: s3://parquet-lab/events-10m.parquet
```

### 6. CSV를 날짜 파티션 Parquet으로 변환

[partition.py](../lab/partition.py)는 DuckDB의 `COPY ... PARTITION_BY (event_date)` 하나로 S3의 CSV를 읽어 날짜별 Parquet 30개로 씁니다. `ORDER BY event_time`은 파티션 안에서도 시간 순서를 지키게 합니다.

```bash
uv run partition.py
aws s3 rm s3://parquet-lab/by_date/ --recursive --quiet
```

```text
objects 30, total 99.2 MiB
first by_date/event_date=2026-11-01/data_0.parquet 3.3 MiB
event_date filter  GET   4    0.5 MiB  0.05s  (100000, 3995872971.0)
user_id filter     GET  62   20.6 MiB  0.19s  (4, 213677.0)
```

날짜 조건은 key 경로만 보고 29개 파일을 열지 않았습니다. 반대로 파티션 키가 아닌 `user_id` 조건은 30개를 모두 열어 GET이 62번 나갔습니다(실행마다 1~2번 차이가 납니다). 파티션은 자주 거르는 열에만 만들고, 파일 하나가 지나치게 작아지지 않는 열을 고릅니다. 이 데이터에서는 3.3MiB라 작은 편이며, 실무에서는 하루 데이터가 수백 MiB는 될 때 날짜 파티션이 알맞습니다.

### 7. 쓰는 중에 강제 종료

쓰기가 끝나기 전에 프로세스를 죽이면 무엇이 남는지 봅니다. 3초 뒤는 part를 10개쯤 올린 시점입니다.

```bash
(uv run write_s3.py parquet 10000000 crash.parquet &); sleep 3; pkill -9 -f "write_s3.py parquet"; sleep 1
aws s3api head-object --bucket parquet-lab --key crash.parquet
```

```text
aws: [ERROR]: An error occurred (404) when calling the HeadObject operation: Not Found
```

footer를 쓰지 못했고 `CompleteMultipartUpload`도 부르지 못했으므로 객체는 존재하지 않습니다. 읽는 쪽이 반쯤 쓰인 Parquet을 만날 일은 없습니다. 올라간 part는 따로 남아 있습니다.

```bash
aws s3api list-multipart-uploads --bucket parquet-lab --query 'Uploads[].{Key:Key,UploadId:UploadId}'
UPLOAD_ID=$(aws s3api list-multipart-uploads --bucket parquet-lab --query "Uploads[?Key=='crash.parquet']|[0].UploadId" --output text)
aws s3api list-parts --bucket parquet-lab --key crash.parquet --upload-id "$UPLOAD_ID" --query '{parts:length(Parts),bytes:sum(Parts[].Size)}'
```

```text
[
    {
        "Key": "crash.parquet",
        "UploadId": "fH4afCgobavOMJ23DIybTi-qcxp_oXWwfNohA8ANq2w"
    }
]
{
    "parts": 11,
    "bytes": 115343360
}
```

`aws s3 ls`에는 보이지 않는 110MiB가 남았습니다. 실제 S3에서는 이 part도 저장 요금에 들어갑니다. `UploadId`와 part 수는 실행마다 다릅니다.

### 8. 끝나지 않은 업로드를 지우는 lifecycle 설정

`PutBucketLifecycleConfiguration`으로 하루가 지난 미완료 업로드를 지우게 합니다. 대용량 쓰기를 하는 버킷에서는 이 규칙을 함께 둡니다.

```bash
aws s3api put-bucket-lifecycle-configuration --bucket parquet-lab --lifecycle-configuration \
  '{"Rules":[{"ID":"abort-incomplete","Status":"Enabled","Filter":{},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":1}}]}'
aws s3api get-bucket-lifecycle-configuration --bucket parquet-lab --query 'Rules[].[ID,Status,AbortIncompleteMultipartUpload]' --output json
```

응답에 방금 넣은 규칙이 보이면 저장된 것입니다. 이 실습은 설정 저장까지만 다룹니다. emulator에서 하루를 기다려 실제로 지워지는지는 확인하지 않았습니다. `crash.parquet`의 part는 [setup.md](setup.md)의 down에서 함께 사라집니다.

## 부록. 실무에서 얻는 것

row group은 읽기 병렬도와 pruning의 단위이자 쓰기 메모리의 단위입니다. 크게 잡으면 압축이 잘 되고 GET이 줄지만 Writer가 그만큼 들고 있어야 하고 건너뛰는 정밀도가 떨어집니다. 이 실습의 50만 행은 압축 후 약 17MiB이며, 실무에서는 64~256MiB 사이를 시작점으로 두고 조회 패턴을 보며 조절하는 경우가 많습니다.

쓰기는 "한 번에 완성하고 다시 열지 않는다"를 전제로 설계합니다. 같은 key에 이어 쓰지 않고 새 key에 새 파일을 만든 뒤, 목록을 바꾸는 일은 파티션 경로나 Iceberg 같은 테이블 포맷에 맡깁니다.

## 참고 문서

1. [Amazon S3 multipart upload limits](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html)
2. [PyArrow ParquetWriter](https://arrow.apache.org/docs/python/generated/pyarrow.parquet.ParquetWriter.html)
3. [DuckDB Partitioned Writes](https://duckdb.org/docs/stable/data/partitioning/partitioned_writes)
