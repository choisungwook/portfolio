# 시나리오 4. 저장 용량이 줄어드는 이유

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 열의 성질에 맞는 encoding과 압축으로 저장 바이트를 줄이는 기능 |
| 쓰는 도구 | [storage.py](../lab/storage.py) |
| 입력 | 주문 이벤트 300만 행, 9개 열 |
| 작업 | 1 옵션을 하나씩 켜기 2 열별로 줄어든 지점 찾기 |
| 달성할 것 | 용량을 줄인 것이 열 배치, encoding, 압축, 정렬, 타입 중 무엇인지 열마다 설명한다 |

## 열로 모으는 것은 준비이고, 줄이는 것은 encoding과 압축입니다

`status` 열 300만 개에는 값이 다섯 종류뿐입니다. 행으로 저장하면 `DELIVERED` 사이에 시각과 금액이 끼어 반복이 흩어집니다. 열로 모으면 사전 `0=DELIVERED, 1=SHIPPED, ...`를 한 번 적고 숫자만 나열할 수 있습니다. 다섯 종류를 나타내는 데는 3비트면 됩니다. 이 단계가 encoding입니다. 그 결과를 zstd나 snappy가 다시 누르는 단계가 압축입니다.

encoding은 값의 의미를 이용하고 압축은 바이트의 반복을 이용합니다. 그래서 encoding이 잘 맞는 열은 압축 없이도 작아지고, 무작위 값은 둘 다 거의 듣지 않습니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| PLAIN | 값을 타입 크기 그대로 나열 | `quantity` 8바이트 × 300만 |
| DICTIONARY + RLE/bit-packing | 값 사전과 짧은 번호로 바꾸고, 번호를 필요한 비트 수로 적음 | `country` 17.17MiB → 1.08MiB |
| DELTA_BINARY_PACKED | 앞 값과의 차이만 적음 | `order_id` 22.90MiB → 0.02MiB |
| dictionary fallback | 사전이 너무 커지면 PLAIN으로 돌아가는 동작 | `user_id` 24.13MiB |
| cardinality | 서로 다른 값의 수 | `status` 5, `user_id` 100만 |

## 시스템이 이 기능을 제공해야 하는 이유

S3 저장 요금은 바이트에 비례하고, 스캔 요금과 네트워크 시간도 바이트에 비례합니다. CSV.gz도 용량은 줄이지만 파일 하나가 압축 흐름 하나라서 중간 열만 풀 수 없습니다. Parquet은 page마다 따로 압축하므로 작게 저장하면서도 필요한 chunk만 풉니다.

## 대안 비교

| 방식 | 이 데이터의 크기 | 일부만 읽기 |
|---|---|---|
| CSV | 308.1MiB | 안 됨 |
| CSV.gz | 126.1MiB | 안 됨 |
| Parquet snappy | 174.0MiB | 됨 |
| Parquet zstd | 102.6MiB | 됨 |
| Parquet zstd + delta + 16바이트 UUID | 80.7MiB | 됨 |

snappy Parquet은 CSV.gz보다 큽니다. "Parquet이 무조건 gzip보다 작다"가 아니라 codec까지 같이 정해야 비교가 됩니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `NO_DICT`, `DICT_ONLY`, `TUNED` | 한 번에 한 조건만 바꾸는 쓰기 옵션 ([storage.py](../lab/storage.py)) |
| `compare_options` | 옵션별 파일 전체 크기 |
| `compare_columns` | footer의 `total_compressed_size`를 열별로 합산 |

## 흐름

값이 파일의 바이트가 되기까지 거치는 단계입니다.

```mermaid
flowchart LR
  V["열의 값"] --> E{"encoding"}
  E -->|"종류가 적음"| D["DICTIONARY + RLE"]
  E -->|"차이가 작음"| T["DELTA_BINARY_PACKED"]
  E -->|"그 외"| P["PLAIN"]
  D --> Z["zstd, snappy 압축"]
  T --> Z
  P --> Z
  Z --> PAGE["page"] --> CHUNK["column chunk"]
```

## 실습

`lab/`에서 실행합니다. 메모리 안에서만 쓰므로 S3 객체는 만들지 않습니다.

### 1. 옵션을 하나씩 켠 크기 비교

[storage.py](../lab/storage.py)는 두 표를 이어서 출력합니다. 첫 번째 표에서 바로 윗줄과의 차이를 봅니다.

```bash
uv run storage.py
```

```text
csv                                          308.1 MiB   100%
parquet PLAIN, no compression                304.0 MiB    99%
+ dictionary                                 220.1 MiB    71%
+ dictionary, snappy                         174.0 MiB    56%
+ dictionary, zstd                           102.6 MiB    33%
+ delta(order_id, event_time), zstd           91.7 MiB    30%
+ delta, zstd, session_id as 16 bytes         80.7 MiB    26%
same delta, zstd but shuffled rows           107.9 MiB    35%
```

열 배치만 적용한 Parquet은 CSV의 99%입니다. `quantity`의 `3`은 CSV에서 쉼표까지 2바이트지만 int64 PLAIN에서는 8바이트라서 오히려 커지는 열이 있습니다. 용량은 dictionary와 압축에서 줄었습니다.

마지막 줄은 같은 300만 행의 순서만 섞은 결과입니다. 91.7MiB가 107.9MiB로 18% 커졌습니다. 정렬은 쿼리 속도뿐 아니라 용량에도 영향을 줍니다.

### 2. 열별로 줄어든 지점 확인

1단계 출력의 두 번째 표입니다. 왼쪽에서 오른쪽으로 옵션이 하나씩 더해집니다.

```text
column (MiB)       csv   plain   +dict   +zstd  +delta
order_id         21.83   22.90   24.45    4.40    0.02
event_time       68.66   22.90   24.45    7.38    4.02
country          14.31   17.17    1.08    0.92    0.92
status           32.14   35.01    1.07    0.70    0.70
product_id        8.86   22.90    4.69    3.80    3.80
quantity          5.72   22.90    1.09    0.98    0.98
amount           25.26   22.90   24.41   15.87   12.90
user_id          19.71   22.90   24.13   11.57   11.57
session_id      111.58  114.46  114.75   57.01   56.79
```

- `country`, `status`, `quantity`는 cardinality가 낮아 dictionary에서 거의 다 줄었습니다.
- `order_id`는 1씩 늘어나 차이가 모두 같습니다. delta가 300만 개를 0.02MiB로 만들었습니다. dictionary만 쓰면 값이 전부 달라 사전과 fallback 때문에 PLAIN보다 커졌습니다.
- `event_time`은 CSV의 `2026-11-10 00:00:00.123` 같은 문자열이 8바이트 정수가 되는 것만으로 1/3이 됐습니다.
- `amount`가 `+delta`에서 줄어든 것은 delta 때문이 아닙니다. 이 옵션이 `amount`에서 dictionary를 뺐기 때문이며, 무작위에 가까운 값에는 사전 시도 자체가 손해였습니다.
- `session_id`는 무작위 UUID라 zstd 뒤에도 57MiB로 전체의 절반이 넘습니다. UUID 하나의 정보량이 약 16바이트이므로 문자열로 두는 한 이보다 크게 줄지 않습니다. 36글자 대신 16바이트 binary로 저장하면 파일 전체가 91.7MiB에서 80.7MiB가 됩니다.

## 부록. 실무에서 얻는 것

용량을 줄이려면 codec의 압축 레벨보다 열별 크기를 먼저 봅니다. 이 데이터에서는 열 하나(`session_id`)가 절반을 넘으므로, 그 열이 필요한지와 어떤 타입으로 저장할지가 나머지 모든 옵션보다 큰 결정입니다. 다음으로 정렬 키, 그다음이 codec입니다.

zstd는 snappy보다 작지만 쓰기 CPU를 더 씁니다. 자주 다시 쓰는 임시 데이터는 snappy, 오래 두고 읽는 데이터는 zstd를 고르는 식으로 나눕니다. delta encoding은 오래된 reader가 지원하지 않을 수 있으므로 읽는 쪽 엔진의 버전을 확인한 뒤 켭니다.

## 참고 문서

1. [Apache Parquet Encodings](https://parquet.apache.org/docs/file-format/data-pages/encodings/)
2. [PyArrow write_table](https://arrow.apache.org/docs/python/generated/pyarrow.parquet.write_table.html)
