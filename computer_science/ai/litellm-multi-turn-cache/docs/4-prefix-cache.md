# 4. Prefix cache는 앞부분이 그대로일 때만 계산을 건너뛴다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 모델 서버의 prefix cache와 LiteLLM session affinity |
| 쓰는 도구 | Ollama 두 대, `config/exact.yaml`, `config/affinity.yaml` |
| 입력 | 같은 8개 질문을 history 구성만 바꿔 전송 |
| 작업 | 1. history 구성 3가지 비교 2. 기본 라우팅 3. session affinity |
| 달성할 것 | prefix cache를 깨뜨리는 원인 두 가지를 측정값으로 구분 |

## 전체를 받되 앞부분은 다시 계산하지 않는다

모델 서버는 prompt를 앞에서부터 계산하며 token마다 key와 value를 만듭니다. 이 값은 그 token과 앞선 token에만 의존합니다. 그래서 다음 요청의 앞부분이 똑같으면 저장해 둔 KV를 이어 쓰고 새로 붙은 부분만 계산합니다. 질문에서 기대한 "앞은 캐시, 뒤만 처리"가 실제로 일어나는 곳입니다.

조건은 엄격합니다. 앞에서부터 비교하다 token 하나가 달라지면 그 뒤는 전부 다시 계산합니다. 또 KV는 그것을 계산한 서버의 메모리에 있습니다. 다른 서버로 간 요청은 재사용할 것이 없습니다.

| 깨지는 원인 | 고치는 레이어 | 방법 |
|---|---|---|
| history 앞부분이 매번 바뀐다 | 클라이언트 | 고정된 내용을 앞에, 바뀌는 값을 맨 뒤에 둔다 |
| 세션이 배포 사이를 옮겨 다닌다 | LiteLLM Router | session affinity |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| Ollama a, b | 각자의 KV cache를 가진다. `OLLAMA_NUM_PARALLEL=1`이라 슬롯은 하나다 |
| tap a, b | `prompt_eval_cached_count`와 `prompt_eval_duration`을 기록한다 |
| LiteLLM Router | `chat-lb` 요청을 a와 b 가운데 하나로 보낸다 |

## 흐름

session affinity 유무에 따라 같은 세션이 KV cache를 만나는지 나타낸 흐름입니다.

```mermaid
flowchart TB
  S["세션 1의 5턴"] --> Q{"affinity 설정"}
  Q -->|"없음"| X["무작위로 a 선택"] --> XA["a에는 이 세션의 KV가 없음<br/>1,303 token 계산"]
  Q -->|"있음"| Y["1턴에서 고른 배포 유지"] --> YA["KV 재사용<br/>27 token만 계산"]
```

## 실습

### 1. history 구성 방식 세 가지 비교

배포가 하나인 `chat` 모델로 세 세션을 보냅니다. LiteLLM 응답 캐시는 요청마다 `no-cache`, `no-store`로 껐습니다.

```bash
LITELLM_CONFIG=exact docker compose up -d --wait litellm
python3 client/run.py prefix
```

| 방식 | 하는 일 | 2~8턴 prompt 계산 합계 | 8턴 재사용 token |
|---|---|---|---|
| `append-only` | 뒤에만 추가 | 1,252ms | 1,511 / 1,538 |
| `sliding-window` | system과 최근 5개 메시지만 유지 | 3,095ms | 1,069 / 1,192 |
| `timestamp-first` | system prompt 맨 앞에 현재 시각 추가 | 36,623ms | 17 / 1,549 |

`timestamp-first`는 보낸 내용이 거의 같은데 계산 시간이 29배입니다. 첫 줄이 매번 달라 그 뒤를 전부 다시 계산했기 때문입니다.

`sliding-window`는 token을 줄였는데도 계산 시간이 `append-only`보다 깁니다. 오래된 메시지를 지우는 순간 system prompt 뒤의 내용이 전부 밀려, 재사용 범위가 system prompt의 1,069 token에서 멈춥니다.

### 2. 배포 두 개와 기본 라우팅

이번에는 a와 b 두 배포를 묶은 `chat-lb`로 세션 하나를 보냅니다.

```bash
python3 client/run.py loadbalance loadbalance-shuffle
```

기본 라우팅은 무작위라 실행마다 순서가 다릅니다. 아래 실행에서는 5턴이 처음으로 a로 갔습니다.

```text
t4 | provider[b] msgs= 8 prompt=1243 cached=1221 eval=   193ms
t5 | provider[a] msgs=10 prompt=1303 cached=   3 eval=  5328ms
t6 | provider[b] msgs=12 prompt=1371 cached=1276 eval=   503ms
```

5턴은 history를 처음 본 a가 전체를 계산해 5.3초가 걸렸습니다. 6턴은 b로 돌아왔지만 b가 보지 못한 5턴 분량을 더 계산했습니다.

### 3. session affinity 적용

[affinity.yaml](../config/affinity.yaml)은 `optional_pre_call_checks: ["session_affinity"]`를 더한 설정입니다. 클라이언트는 `x-litellm-session-id` 헤더로 세션을 알립니다. 2번 실습도 같은 헤더를 보냈으므로 차이는 설정 하나입니다.

```bash
LITELLM_CONFIG=affinity docker compose up -d --wait litellm
python3 client/run.py loadbalance loadbalance-affinity
```

8턴이 모두 a로 갔고 2~8턴의 계산 합계는 6,927ms에서 1,218ms로 줄었습니다.

![history 구성과 라우팅에 따른 턴별 prompt 계산 시간. 시각을 맨 앞에 넣은 세션은 매 턴 4~6초, 기본 라우팅은 5턴에서 5.3초로 솟는다](../imgs/prefix-cache.png)

## 부록. 실무에서 얻는 것

- 현재 시각, 요청 ID, 사용자별 값은 system prompt 맨 앞이 아니라 마지막 user 메시지에 둡니다.
- history를 줄여야 하면 매 턴 하나씩 밀지 말고, 한도에 가까워졌을 때 한 번에 요약합니다. 캐시가 깨지는 횟수가 매 턴에서 한 번으로 줄어듭니다.
- affinity는 부하를 세션 단위로 묶습니다. 긴 세션이 한 배포에 몰릴 수 있으므로 배포별 부하를 함께 봅니다.
- LiteLLM을 여러 대 띄우면 세션과 배포의 짝을 공유해야 합니다. Redis 또는 Valkey를 Router에 연결하지 않으면 프로세스마다 따로 기억합니다. 이 실습은 LiteLLM 한 대로만 확인했습니다.
- 슬롯이 하나인 서버에 여러 세션이 번갈아 오면 서로의 KV를 밀어냅니다. 이 실습은 한 번에 한 세션만 보냈으므로 동시 세션에서의 재사용률은 따로 측정해야 합니다.

## 참고 문서

1. [LiteLLM Router](https://docs.litellm.ai/docs/routing)
2. [LiteLLM Responses API: session affinity](https://docs.litellm.ai/docs/response_api)
