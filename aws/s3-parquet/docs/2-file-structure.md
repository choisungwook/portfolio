# 시나리오 2. S3에서 Parquet 파일 구조 읽기

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 파일 전체를 받지 않고 끝부분의 footer만 읽어 구조를 아는 기능 |
| 쓰는 도구 | AWS CLI, [inspect_footer.py](../lab/inspect_footer.py) |
| 입력 | `events.parquet` 102.6MiB ([3-bulk-write.md](3-bulk-write.md) 1단계에서 생성) |
| 작업 | 1 끝 8바이트 2 footer 해석 |
| 달성할 것 | 7.6KiB만 읽고 102.6MiB 파일의 열 위치와 값 범위를 안다 |

## footer는 파일 끝에 있는 목차입니다

책의 목차는 앞에 있지만 Parquet의 목차는 뒤에 있습니다. 쓰는 쪽은 데이터를 다 쓰기 전까지 열마다 몇 바이트가 될지 모르기 때문입니다. 데이터를 먼저 흘려보내고 위치와 통계를 마지막에 적으면 이미 쓴 곳으로 돌아갈 필요가 없습니다. 이 순서 덕분에 되감기가 없는 S3 멀티파트 업로드에도 그대로 쓸 수 있습니다.

아래 그림에서 Reader는 footer를 먼저 읽고, footer가 알려 준 offset으로 column chunk를 찾습니다. 실제 파일에서 footer의 물리적 위치는 모든 row group 뒤입니다.

![Reader가 footer를 먼저 읽고 row group 안의 column chunk를 찾는 구조](../imgs/haru-file-layout.png)

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| magic number | 형식을 나타내는 고정 바이트. 파일의 처음과 끝에 있습니다 | `PAR1` |
| footer length | 끝에서 8~5번째 바이트의 little-endian 정수 | `81 1e 00 00` = 7,809 |
| plain 크기 | encoding을 적용하고 압축하기 전 크기 | `country` 189,474바이트 |
| stored 크기 | 압축까지 끝난 크기 | `country` 158,196바이트 |

## 시스템이 이 기능을 제공해야 하는 이유

S3 객체는 GET의 `Range` 헤더로 일부만 받을 수 있지만, 어느 구간이 필요한지는 S3가 알려 주지 않습니다. CSV에는 이 정보가 없어서 처음부터 끝까지 읽어야 합니다. footer가 있으면 요청 두 번으로 "무엇을 읽지 않아도 되는지"를 정할 수 있습니다.

## 대안 비교

| 방식 | 위치 정보 | 구조를 알기 위해 읽는 양 |
|---|---|---|
| CSV | 없음 | 파일 전체 |
| 별도 metadata 파일 | 데이터 밖 | 작음. 데이터와 어긋날 수 있음 |
| Parquet footer | 파일 안 | 7.6KiB |
| Iceberg manifest | 여러 파일의 통계를 모은 파일 | manifest. 파일을 열기 전에 파일 단위로 건너뜀 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| S3 | `Range` 요청에 `206 Partial Content`로 바이트 구간을 돌려줍니다 |
| footer | row group, column chunk의 offset, encoding, 최솟값과 최댓값을 담습니다 |
| `inspect_footer.py` | 끝 8바이트와 footer만 GET해 해석합니다 |

## 흐름

footer만 읽어 구조를 알아내는 요청 순서입니다.

```mermaid
sequenceDiagram
  participant C as inspect_footer.py
  participant S as S3
  C->>S: GET Range bytes=-8
  S-->>C: footer 길이 7809, PAR1
  C->>S: GET Range bytes=-7817
  S-->>C: footer
  Note over C: offset, encoding, min/max 해석
```

## 실습

[setup.md](setup.md)의 연결을 마친 셸의 `lab/`에서 실행합니다.

### 1. GetObject Range로 끝 8바이트 읽기

`GetObject`에 `--range bytes=-8`을 주면 끝에서 8바이트만 받습니다. 응답의 `ContentRange`에서 받은 구간과 전체 크기를 봅니다.

```bash
aws s3api get-object --bucket parquet-lab --key events.parquet --range bytes=-8 /tmp/tail.bin --query ContentRange
xxd /tmp/tail.bin
```

```text
"bytes 107616310-107616317/107616318"
00000000: 811e 0000 5041 5231                      ....PAR1
```

마지막 4바이트 `PAR1`은 magic number이고, 앞 4바이트 `81 1e 00 00`을 little-endian으로 읽으면 `0x1e81`, 곧 7,809입니다. footer가 끝에서 7,809 + 8바이트 앞에서 시작한다는 뜻입니다.

### 2. footer 해석

[inspect_footer.py](../lab/inspect_footer.py)의 `read_footer`가 1단계를 코드로 반복하고, 그 길이만큼만 다시 받아 pyarrow로 해석합니다.

```bash
uv run inspect_footer.py events.parquet
```

```text
last 8 bytes: b'\x81\x1e\x00\x00PAR1' -> footer length 7809, magic PAR1
rows 3000000, row groups 6, columns 9, footer 7809 bytes
  column          offset       plain      stored  encodings
  order_id             4     4272637      769459  PLAIN,RLE,RLE_DICTIONARY
  event_time      769463     4272629     1289818  PLAIN,RLE,RLE_DICTIONARY
  country        2059281      189474      158196  PLAIN,RLE,RLE_DICTIONARY
  status         2217477      186200      136068  PLAIN,RLE,RLE_DICTIONARY
  product_id     2353545      819865      658055  PLAIN,RLE,RLE_DICTIONARY
  quantity       3011600      190452      171676  PLAIN,RLE,RLE_DICTIONARY
  amount         3183276     4266165     2771972  PLAIN,RLE,RLE_DICTIONARY
  user_id        5955248     4216306     2022462  PLAIN,RLE,RLE_DICTIONARY
  session_id     7977710    20053954     9944516  PLAIN,RLE,RLE_DICTIONARY
  row group 0: event_time 2026-11-01 00:00:00.735000 ~ 2026-11-05 23:59:59.760000
  row group 1: event_time 2026-11-06 00:00:00.864000 ~ 2026-11-10 23:59:59.674000
  row group 2: event_time 2026-11-11 00:00:00.585000 ~ 2026-11-15 23:59:59.437000
  row group 3: event_time 2026-11-16 00:00:00.484000 ~ 2026-11-20 23:59:59.349000
  row group 4: event_time 2026-11-21 00:00:00.097000 ~ 2026-11-25 23:59:59.184000
  row group 5: event_time 2026-11-26 00:00:00.719000 ~ 2026-11-30 23:59:59.700000
  row group 0: user_id 1 ~ 1000000
  row group 1: user_id 2 ~ 1000000
  row group 2: user_id 2 ~ 1000000
  row group 3: user_id 6 ~ 1000000
  row group 4: user_id 3 ~ 999997
  row group 5: user_id 1 ~ 999999
```

세 가지를 확인합니다. 첫 chunk의 offset이 4인 것은 파일 앞 4바이트도 `PAR1`이기 때문입니다. 한 chunk의 offset에 stored를 더하면 다음 chunk의 offset이 되므로 같은 열이 연속해 있고, 열 하나는 Range GET 하나로 읽을 수 있습니다. 예를 들어 `country`는 2,059,281 + 158,196 = 2,217,477에서 끝나고 바로 `status`가 시작합니다.

통계는 열마다 쓸모가 다릅니다. `event_time`은 row group마다 5일씩 겹치지 않아 날짜 조건으로 5개를 건너뛸 수 있습니다. `user_id`는 모든 row group이 1부터 100만까지를 덮어 어떤 사용자를 찾아도 하나도 건너뛰지 못합니다. 이 차이가 [5-query-speed.md](5-query-speed.md)의 결과를 정합니다.

## 부록. 실무에서 얻는 것

느린 쿼리를 만나면 엔진 설정보다 footer를 먼저 보는 편이 빠릅니다. row group의 min과 max가 겹치면 어떤 엔진을 써도 건너뛸 수 없고, 겹치지 않으면 정렬이 제대로 된 것입니다. footer는 열 수와 row group 수의 곱에 비례해 커지므로 무작정 잘게 나누는 것도 손해입니다([6-when-not-parquet.md](6-when-not-parquet.md)의 5단계).

## 참고 문서

1. [Apache Parquet File Format](https://parquet.apache.org/docs/file-format/)
