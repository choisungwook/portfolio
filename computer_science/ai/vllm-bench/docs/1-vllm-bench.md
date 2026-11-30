# 1. vllm bench 동작 원리: 클라이언트가 스트리밍 chunk 시각으로 계산하는 지연 시간

`vllm bench serve`는 OpenAI 호환 서버에 비동기 HTTP 요청을 보내고, 스트리밍 응답의 chunk가 도착한 시각을 기록해 TTFT, TPOT, ITL을 계산하는 클라이언트입니다. 모든 값이 클라이언트에서 측정되므로 게이트웨이와 라우터를 거친 시간까지 포함됩니다. 이 성질 덕분에 [vLLM Semantic Router 설계](../../vllm-semantic-router/docs/0-design.md)의 시나리오 4에서 경유 계층별 비용을 비교할 수 있지만, 같은 이유로 늘어난 시간이 Envoy, 라우터, vLLM 중 어디서 생겼는지는 bench 결과만으로 나눌 수 없습니다. 옵션 의미는 vLLM 버전마다 바뀌므로 설치한 버전의 문서로 확인합니다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 온라인 서빙의 지연 시간과 처리량 측정 |
| 쓰는 도구 | `vllm bench serve` |
| 입력 | 데이터셋(`random`, `custom`, Mooncake trace), `--request-rate`, `--max-concurrency`, `--num-prompts` |
| 작업 | [vLLM Semantic Router 설계](../../vllm-semantic-router/docs/0-design.md)의 시나리오 3, 4 |
| 달성할 것 | 출력에 나오는 각 지표가 어떤 시각의 차이인지 설명하고, 경유 계층별 차이를 해석할 수 있음 |

## vllm bench가 재는 것과 재지 않는 것

`vllm bench`에는 성격이 다른 하위 명령이 있습니다.

| 명령 | 측정 대상 | 서버 필요 여부 |
|---|---|---|
| `vllm bench serve` | HTTP로 실행 중인 서버. 요청 도착 패턴을 흉내 냄 | 필요 |
| `vllm bench throughput` | 프로세스 안에서 엔진을 직접 돌린 오프라인 처리량 | 불필요 |
| `vllm bench latency` | 고정 크기 배치 하나의 처리 시간 | 불필요 |

게이트웨이 비용은 HTTP 경로에서만 생기므로 이 핸즈온은 `vllm bench serve`만 씁니다. `serve`는 서버 내부의 큐 대기, prefill, decode 시간을 따로 나눠 보여 주지 않습니다. 클라이언트에서 본 시각만 있으므로, 내부 구간을 나누려면 vLLM의 Prometheus 메트릭을 함께 봐야 합니다.

### 용어

| 용어 | 뜻 | 계산 |
|---|---|---|
| TTFT (Time To First Token) | 요청을 보낸 뒤 첫 출력 chunk가 도착하기까지의 시간 | 첫 chunk 도착 시각 - 요청 시작 시각 |
| ITL (Inter-Token Latency) | 연속한 chunk 사이의 간격. 요청 하나에 여러 값이 생김 | chunk(n) 도착 시각 - chunk(n-1) 도착 시각 |
| TPOT (Time Per Output Token) | 첫 토큰 이후 출력 토큰 하나당 평균 시간. 요청 하나에 값 하나 | (E2EL - TTFT) / (출력 토큰 수 - 1) |
| E2EL (End-to-End Latency) | 요청 시작부터 마지막 chunk까지 | 마지막 chunk 도착 시각 - 요청 시작 시각 |
| request throughput | 초당 완료 요청 수 | 완료 요청 수 / 전체 소요 시간 |
| goodput | SLO를 모두 만족한 요청만 센 처리량 | SLO 만족 요청 수 / 전체 소요 시간 |

## 측정 도구가 부하 모양을 만들어야 하는 이유

서버 성능은 "초당 몇 요청이 어떤 간격으로 오는가"에 따라 달라집니다. 요청을 앞 요청이 끝난 뒤에만 보내는 방식(closed loop)은 서버가 느려지면 부하도 함께 줄어 과부하 상황을 재현하지 못합니다. `vllm bench serve`는 응답과 무관하게 정해진 시각에 요청을 보내는 open loop로 동작하고, 필요하면 동시성 상한을 겹쳐 씁니다. 동시성 상한에 걸리기 시작하면 다음 요청이 앞 요청의 완료를 기다리므로 그 구간부터는 closed loop에 가까워집니다.

## 요청 도착 시각을 만드는 방식

`--request-rate`가 `inf`이면 모든 요청을 시각 0에 한꺼번에 보냅니다. 값이 있으면 요청 사이 간격을 gamma 분포에서 뽑습니다. vLLM 소스의 계산은 `shape=burstiness`, `scale=1/(request_rate*burstiness)`이고, gamma 분포의 평균은 shape × scale이므로 평균 간격은 burstiness와 관계없이 `1/request_rate`입니다. 이 계산을 어느 버전의 소스에서 읽었는지는 아래 버전 차이 때문에 구현 시 설치한 버전의 소스로 다시 확인해야 합니다.

- `burstiness=1`이면 gamma 분포가 지수 분포가 되어 도착이 Poisson process를 따릅니다.
- 1보다 작으면 간격의 분산이 커져 요청이 몰렸다 비었다를 반복합니다.
- 1보다 크면 간격이 평균 근처에 모여 균일한 도착에 가까워집니다.

이 의미가 모든 버전에서 같지는 않은 것 같습니다. v0.32 문서는 `--burstiness`를 "본 부하와 별도로 단일 토큰 probe 요청을 그 속도로 보내 지연 시간을 따로 보고하는 옵션"으로 설명합니다. 문서 설명이 맞다면 같은 옵션 이름이 전혀 다른 실험을 의미하게 되므로, 결과를 남길 때 vLLM 버전을 함께 적고 설치한 버전의 `--help` 출력으로 의미를 확인합니다.

`--max-concurrency`는 동시에 처리 중인 요청 수의 상한입니다. 정해진 도착 시각이 와도 상한에 걸리면 앞 요청이 끝날 때까지 기다립니다. 서버가 따라오지 못하면 보내진 요청률이 `--request-rate`보다 낮아지므로, 출력에 찍힌 처리량을 설정값과 대조해야 합니다.

## 기본 제공 데이터셋

`--dataset-name`이 정하는 것은 "어떤 프롬프트를, 어떤 입력·출력 길이로 보낼지"입니다. 도착 시각은 앞 절의 `--request-rate`가 따로 정하므로, 데이터셋을 바꿔도 요청이 도착하는 패턴은 바뀌지 않습니다(trace를 재생하는 경우는 예외로 아래 Mooncake 절에서 다룹니다). 다만 입력·출력 길이가 바뀌면 요청 하나가 쓰는 prefill과 decode 계산량이 바뀌므로, 같은 요청률이라도 서버가 받는 부담은 데이터셋마다 다릅니다. 데이터셋을 바꾼 측정끼리는 요청률만 같다고 같은 부하로 보지 않습니다. 기본값은 `random`입니다. 아래 목록은 v0.22.1 문서 기준이고, "v0.14 이후 추가"와 "deprecated" 표기는 다른 버전 문서와 대조한 내용이라 정확한 도입·폐기 버전은 확인 필요입니다. 버전마다 항목이 늘거나 deprecated로 바뀌므로 설치한 버전의 `vllm bench serve --help`로 확인합니다.

| 이름 | 프롬프트 출처 | 이 핸즈온에서 쓰는 경우 |
|---|---|---|
| `random` | 무작위 토큰. `--random-input-len`, `--random-output-len`, `--random-range-ratio`로 길이 분포 지정 | 시나리오 3 기준선. 길이를 통제하기 쉬움 |
| `random-mm` | 무작위 토큰에 이미지 같은 멀티모달 입력 추가 | 사용하지 않음 |
| `random-rerank` | rerank 모델용 무작위 query·document 쌍 | 사용하지 않음 |
| `sharegpt` | ShareGPT 대화 JSON(`--dataset-path`로 파일 지정). 사람이 나눈 대화의 길이 분포 | 사람의 대화에 가까운 길이 분포가 필요할 때. 공개 시점의 ChatGPT 사용 패턴이라 이 핸즈온의 트래픽을 대표하지는 않음 |
| `burstgpt` | BurstGPT trace의 입력·출력 길이. trace의 도착 시각까지 쓰는지는 확인 필요 | 길이 분포만 공개 운영 trace를 따를 때 |
| `sonnet` | 셰익스피어 소네트를 이어 붙인 프롬프트. 2026년 11월 latest 문서에서 deprecated로 표기 | 사용하지 않음 |
| `hf` | Hugging Face Hub 데이터셋(`--dataset-path`에 HF ID) | 공개 평가셋을 프롬프트로 쓸 때 |
| `custom` | 로컬 JSONL. 한 줄에 `prompt` 하나 | Semantic Router용 자연어 프롬프트 묶음(수학, 잡담) |
| `custom_audio`, `custom_image`, `custom_mm` | 멀티모달 입력을 담은 로컬 JSONL. v0.14 이후 추가 | 사용하지 않음 |
| `prefix_repetition` | 공통 prefix를 반복하는 합성 프롬프트 | prefix caching 효과를 일부러 보려 할 때. 경유 계층 비교에서는 피함 |
| `spec_bench`, `speed_bench` | speculative decoding 평가용 프롬프트. `speed_bench`는 v0.14 이후 추가 | 사용하지 않음 |

데이터셋을 고를 때 이 핸즈온의 기준은 두 가지입니다. 측정하려는 값이 길이에만 의존하면(`random`) 길이를 통제할 수 있는 쪽이 비교에 유리하고, 프롬프트 내용이 결과를 바꾸면(Semantic Router 분류, prefix caching) 내용을 통제할 수 있는 `custom`이 맞습니다.

## Mooncake trace 연동

Mooncake는 Moonshot AI가 Kimi 서빙 구조를 공개한 프로젝트이고, FAST'25 논문과 함께 운영 요청 trace를 JSONL로 공개했습니다. 같은 이름이 두 가지를 가리키므로 먼저 나눠야 합니다.

| 이름 | 무엇 | vLLM과의 관계 |
|---|---|---|
| Mooncake trace | 운영 요청의 도착 시각, 입력·출력 길이, prefix 블록 hash를 담은 JSONL | 벤치마크 입력. 이 절의 대상 |
| Mooncake Transfer Engine, Mooncake Store | prefill과 decode를 나눈 구성에서 KV cache를 노드 사이로 전송·저장하는 엔진 | vLLM의 KV connector로 연동. 이 핸즈온의 범위 밖 |

trace 한 줄은 다음 형태입니다. 프롬프트 원문은 공개되지 않았고(개인정보 보호 때문으로 추정), 길이와 hash만 있습니다.

```json
{"timestamp": 0, "input_length": 655, "output_length": 52, "hash_ids": [0, 1, 2]}
```

`timestamp`는 요청 도착 시각(ms)이고, `hash_ids`는 프롬프트를 고정 크기 토큰 블록으로 나눴을 때 각 블록의 hash입니다. 두 요청의 `hash_ids` 앞부분이 같으면 프롬프트 앞부분이 같다는 뜻이라, 원문 없이도 요청 사이의 prefix 공유 구조를 재현할 수 있습니다. 블록 크기는 Mooncake trace 문서 기준 512 토큰으로 알고 있으나 확인 필요입니다.

다만 재현되는 것은 공유 구조이지 cache hit률 자체는 아닙니다. trace의 블록이 vLLM의 KV cache 블록(기본 16 토큰으로 알고 있음, 확인 필요)보다 훨씬 크면, 블록 중간까지만 같은 프롬프트의 공유분은 trace에 드러나지 않습니다. hit률은 서버의 KV cache 용량과 eviction에도 좌우되므로, Kimi 클러스터와 GPU 1장의 hit률이 같다고 볼 수 없습니다.

Mooncake trace를 쓰는 이유는 앞에서 본 gamma 분포 도착과 무작위 프롬프트가 운영 트래픽의 두 가지 성질을 재현하지 못하기 때문입니다. 운영 요청은 시간대별로 몰리는 패턴이 있고, 같은 system prompt나 대화 기록을 공유하는 요청이 많습니다. trace를 재생하면 도착 패턴과 prefix 공유 구조가 공개된 운영 데이터를 따르므로, prefix caching이 운영에 가까운 부하에서 어떻게 동작하는지 볼 수 있습니다.

이때 "운영값"은 Kimi 서비스의 운영값이지 이 핸즈온이 가정하는 서비스의 값이 아닙니다. 모델, 사용자, 프롬프트 길이 분포가 다른 서비스의 trace이므로, 결과는 "이런 모양의 부하에서는 이렇게 동작한다"는 근거이지 우리 트래픽의 예측이 아닙니다. 또 trace는 대규모 클러스터가 받은 요청률이라 GPU 1장에 그대로 재생하면 곧바로 과부하가 됩니다. 시간축을 늘리거나 일부 구간만 잘라 써야 하고, 그렇게 바꾼 만큼 도착 패턴이 원본과 달라지므로 바꾼 방법을 결과와 함께 적습니다.

`vllm bench serve`로 재생하려면 두 가지를 해결해야 합니다.

1. 프롬프트 생성. trace에는 길이와 hash만 있으므로, hash ID마다 고정된 토큰 블록을 만들고 `hash_ids` 순서대로 이어 붙여 프롬프트를 합성합니다. 같은 hash에는 같은 블록을 써야 prefix 공유가 유지됩니다. 마지막 블록은 `input_length`에 맞춰 자릅니다. 합성 결과를 `custom` 데이터셋 JSONL로 저장합니다.
2. 도착 시각. `custom` 데이터셋은 도착 시각을 담지 않아 `--request-rate`의 gamma 분포를 따릅니다. trace의 `timestamp`대로 보내려면 timestamp 기반 재생을 지원하는 데이터셋 옵션을 써야 합니다. 최신 문서에 timestamp대로 재생하는 `timed_trace` 관련 설명이 있으나, 어느 버전에서 어떤 형식을 받는지는 확인 필요입니다.

vLLM 버전에서 timestamp 재생이 안 되면 대안이 있습니다. NVIDIA AIPerf는 `--custom-dataset-type mooncake_trace`로 Mooncake trace를 그대로 읽고, timestamp가 있으면 그 시각에 맞춰 요청을 보냅니다. 다만 도구를 바꾸면 TTFT·ITL 계산 방식이 `vllm bench serve`와 같은지 다시 확인해야 하므로, 경유 계층 비교처럼 같은 도구로 반복하는 측정은 한 도구로만 합니다.

이 핸즈온에서 Mooncake trace는 확장 시나리오로 둡니다. 시나리오 4의 목적은 라우터가 더하는 고정 비용이라 도착 패턴과 prefix 공유를 통제할수록 비교가 쉽고, trace 재생은 그 통제를 일부러 푸는 실험이기 때문입니다. trace를 쓰면 Semantic Router의 분류가 합성 프롬프트(무의미한 토큰)를 받게 되므로, 라우터 경유 측정에는 맞지 않는다는 점도 함께 적어 둡니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| dataset sampler | `--dataset-name`의 데이터셋에서 프롬프트와 기대 출력 길이를 뽑음 |
| tokenizer | 프롬프트 길이를 토큰으로 세고, 버전에 따라 출력 토큰 수 계산에도 사용 |
| 도착 시각 생성기 | gamma 분포로 요청 간격 생성 |
| semaphore | `--max-concurrency` 상한 적용 |
| 비동기 HTTP 클라이언트 | 스트리밍 요청을 보내고 chunk 도착 시각 기록 |
| 집계기 | 요청별 시각으로 TTFT, TPOT, ITL, E2EL, goodput과 percentile 계산 |

## 흐름

요청 하나가 보내지고 지표가 계산되기까지의 순서입니다. 시각 기록은 모두 클라이언트 쪽에서 일어납니다.

```mermaid
sequenceDiagram
  participant B as vllm bench serve
  participant G as 게이트웨이 (선택)
  participant S as vLLM
  Note over B: gamma 분포로 다음 도착 시각 계산, semaphore 획득
  B->>G: 스트리밍 요청 (t0 기록)
  G->>S: 요청 전달
  S-->>B: 첫 chunk (t1 기록, TTFT = t1 - t0)
  S-->>B: 다음 chunk (간격마다 ITL 기록)
  S-->>B: 마지막 chunk (tn 기록, E2EL = tn - t0)
  Note over B: TPOT = (E2EL - TTFT) / (출력 토큰 수 - 1)
```

## 실습 설계

구현 세션에서 아래 비교를 진행합니다. 명령과 출력은 구현 후 채웁니다.

1. vLLM 직접 호출로 `--request-rate`를 단계적으로 올려 TTFT p99가 급격히 늘기 시작하는 요청률을 찾습니다. 시나리오 4는 이 요청률과 그보다 충분히 낮은 요청률 2곳에서 측정합니다. 낮은 부하에서는 서버 큐 대기가 거의 없어 경유 계층이 더하는 시간이 드러나기 쉽고, 한계 근처에서는 큐 대기 변동이 커서 몇 ms 단위의 차이가 묻힐 수 있기 때문입니다.
2. 같은 데이터셋과 seed, 같은 요청률로 kgateway 경유를 측정합니다.
3. 같은 조건으로 Semantic Router 경유를 측정합니다. 이때 프롬프트는 모두 같은 모델로 분류되는 묶음을 쓰고, 그 모델의 직접 호출과 비교합니다. 라우터 비용은 TTFT 증가분으로, ITL과 TPOT은 거의 변하지 않는다고 가정합니다.
4. `--goodput ttft:<ms>`로 SLO를 정해 경유 계층마다 SLO를 만족한 처리량을 비교합니다.

`random` 데이터셋을 쓸 때는 `--ignore-eos`로 출력 길이를 고정합니다. 모델이 일찍 EOS를 내면 출력 길이가 요청마다 달라져 TPOT과 처리량 비교가 흔들립니다. 특히 small과 large 모델은 EOS를 내는 시점이 다르므로, 두 모델이 섞이는 측정에서는 출력 길이를 고정하지 않으면 비교가 성립하지 않습니다.

라우터 비용을 재는 측정은 분류할 프롬프트 내용이 필요하므로 `random` 데이터셋의 무작위 토큰이 아니라 자연어 문장 프롬프트를 써야 합니다. 무작위 토큰은 분류 결과가 어디로 갈지 예측할 수 없고, 분류 시간도 자연어 프롬프트와 다를 수 있습니다. 이 경우 사용자 정의 데이터셋을 쓰고 `--ignore-eos`를 함께 줄 수 있는지는 확인 필요입니다.

## 부록. 측정값을 해석할 때 주의할 점

- chunk는 토큰과 같지 않습니다. 서버가 한 chunk에 토큰 여러 개를 담으면(speculative decoding 등) ITL은 chunk 간격이라 커지고, TPOT은 토큰 수로 나누므로 작아집니다. ITL과 TPOT이 어긋나면 먼저 chunk당 토큰 수를 의심합니다.
- 같은 프롬프트를 반복하면 vLLM의 prefix caching이 prefill을 건너뛰어 TTFT가 캐시 없는 요청보다 작게 측정됩니다. 경유 계층 비교에서는 모든 측정이 같은 조건이면 상대 비교는 유지되지만, 절대값은 운영 기준으로 쓰기 어렵습니다.
- 요청률이 높으면 클라이언트 CPU가 먼저 포화되어 요청을 보내는 시각이 밀립니다. 이때 TTFT 증가는 서버가 아니라 클라이언트에서 생긴 지연입니다. bench Pod의 CPU 사용률을 함께 기록합니다.
- 출력 토큰 수를 서버의 `usage` 값으로 셀지 클라이언트 tokenizer로 셀지는 버전마다 다릅니다. 게이트웨이가 모델 이름을 바꾸는 구성에서는 bench가 쓰는 tokenizer와 응답한 모델의 tokenizer가 다를 수 있으므로 `--tokenizer`를 명시합니다. 요청의 `model` 값이 `auto`이면 bench가 모델 이름으로 tokenizer를 찾는 기본 동작과 충돌할 수 있어서, 요청의 `model` 값은 `--served-model-name`, tokenizer는 `--tokenizer`로 따로 지정합니다. `--served-model-name auto`일 때 bench가 tokenizer를 찾는 동작은 설치한 버전에서 확인 필요입니다.
- 경유 계층이 더하는 시간은 몇 ms 수준일 수 있고, 같은 조건을 반복해도 p99는 실행마다 흔들립니다. 실행 1번의 차이로 결론을 내리지 않고, 같은 조건을 여러 번 반복해 실행 간 편차보다 계층 간 차이가 큰지 먼저 봅니다. 반복 횟수는 구현 시 편차를 보고 정합니다.

## 참고 문서

1. [vllm bench serve CLI (latest)](https://docs.vllm.ai/en/latest/cli/bench/serve.html)
2. [vllm bench serve CLI (v0.32.0)](https://docs.vllm.ai/en/v0.32.0/cli/bench/serve/)
3. [vllm bench serve CLI (v0.19.1)](https://docs.vllm.ai/en/v0.19.1/cli/bench/serve/)
4. [DistServe: goodput 정의 (arXiv 2401.09670)](https://arxiv.org/pdf/2401.09670)
5. [vllm bench serve CLI (v0.22.1, `--dataset-name` 목록)](https://docs.vllm.ai/en/v0.22.1/cli/bench/serve/)
6. [vLLM benchmark CLI 문서 (v0.32.0, 데이터셋 설명)](https://docs.vllm.ai/en/v0.32.0/benchmarking/cli/)
7. [Mooncake GitHub (FAST'25 trace)](https://github.com/kvcache-ai/Mooncake)
8. [NVIDIA AIPerf: Trace replay with Mooncake traces](https://docs.nvidia.com/aiperf/latest/benchmark-modes/trace-replay-with-mooncake-traces)
