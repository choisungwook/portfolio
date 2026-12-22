# 4. vLLM 연동: 요청과 adapter가 결합되는 과정

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | vLLM의 multi-LoRA 서빙. base 모델 하나에 adapter 여러 개를 붙여 요청별로 선택 |
| 쓰는 도구 | [`viz/index.html`](../viz/index.html)의 장면 ④, `vllm serve` |
| 입력 | `--max-loras`(1~4), 요청의 `model` 필드 |
| 작업 | 1) 장면 ④에서 결합 순서 관찰 2) `--max-loras`를 줄여 batch 제약 관찰 3) `vllm serve`로 연동(미실습) |
| 달성할 것 | 요청 하나가 어느 지점에서 어떤 adapter와 결합되는지, 어떤 플래그가 그 지점을 조절하는지 설명할 수 있다 |

이 문서의 vLLM 동작은 2026년 12월 22일의 vLLM `main`(commit `f093833`) 문서와 소스에서 확인한 내용입니다[1], [2]. **`vllm serve` 명령은 GPU 환경에서 실행하지 않았습니다.** 실행 결과가 필요한 단계에는 미실습이라고 표시했습니다.

## vLLM은 adapter를 merge하지 않고 batch 안에서 요청별로 더합니다

[3번 문서](./3-serving-simulation.md)의 세 방식 중 vLLM이 택한 것은 "LoRA 여러 개 동시"입니다. base 가중치 `W`는 GPU에 한 벌만 있고 수정되지 않습니다. LoRA를 붙일 layer마다 vLLM이 wrapper(`BaseLayerWithLoRA`)를 씌우고, 그 안에 adapter를 담을 자리(slot)를 미리 만들어 둡니다[2]. slot은 `lora_a_stacked[max_loras, 1, max_lora_rank, in]`과 `lora_b_stacked[max_loras, 1, out, max_lora_rank]` 두 버퍼입니다. forward 때 wrapper는 base 출력을 먼저 계산한 뒤, batch의 각 행에 그 요청이 가리키는 slot의 `B·A` 결과를 더합니다.

wrapper가 하는 계산을 소스의 docstring 표기로 옮기면 다음과 같습니다[2].

```text
y[i] += x[i] @ lora_a_stacked[indices[i]] @ lora_b_stacked[indices[i]] * scale
```

`indices[i]`가 결합의 핵심입니다. batch의 `i`번째 토큰이 몇 번 slot의 adapter를 써야 하는지 적힌 배열이고, base 모델만 쓰는 요청은 `-1`이라 덧셈을 건너뜁니다. 이 덧셈은 Punica[4]의 방식을 따른 Triton kernel 두 개(`x·A`를 구하는 shrink, 거기에 `B`를 곱하는 expand)가 처리합니다. `α/r` 배율은 adapter를 불러올 때 `B`에 미리 곱해 두므로 실행 중 `scale`은 1입니다.

이 기능이 다루지 않는 것도 있습니다. vLLM은 adapter를 학습하지 않습니다. PEFT 형식으로 이미 학습된 adapter를 읽기만 합니다. 또 adapter를 base에 merge해서 서빙하는 옵션이 아닙니다. merge한 모델을 쓰려면 미리 합친 가중치를 일반 모델로 서빙합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| `model` 필드 | OpenAI 호환 API 요청에서 모델을 고르는 값. adapter 이름을 넣으면 그 adapter가 적용됩니다 | `"model": "customer-a"` |
| slot | GPU의 stacked 버퍼에서 adapter 하나가 차지하는 자리 | 장면 ④의 base 위 얇은 판 |
| `--max-loras` | 한 batch에 함께 있을 수 있는 adapter 종류 수이자 slot 수. 기본값 1 | 장면 ④의 슬라이더 |
| `--max-cpu-loras` | CPU 메모리에 올려 두는 adapter 수(LRU). 기본값은 `--max-loras`와 같고 그보다 작을 수 없습니다 | 장면 ④의 앞쪽 선반 |
| `--max-lora-rank` | 받아들일 adapter의 최대 rank. 기본값 16 | `r=8` adapter면 8 |

### 같은 이름, 다른 뜻

| 용어 | 이 핸즈온 장면 ③ | vLLM |
| --- | --- | --- |
| `maxLoras`, `--max-loras` | batch 한 번에 섞는 adapter 종류 수 | 실행 중인 요청 전체에 걸친 adapter 종류 수. 생성이 여러 step에 걸치므로 한 요청이 끝날 때까지 slot을 잡고 있습니다 |
| merge | `W + B·A`를 `W`에 덮어쓰는 것 | 소스의 `_create_merged_loras_inplace`는 `q`, `k`, `v`처럼 묶여 있는 layer의 LoRA를 하나로 포장하는 것이고 base에 합치는 것이 아닙니다 |

## 요청 하나가 지나가는 경로

요청이 API 서버에 도착해서 응답이 나가기까지 adapter와 만나는 지점을 순서대로 나타낸 흐름입니다.

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API 서버
  participant S as Scheduler
  participant M as LoRA manager
  participant G as GPU (base W + slot)
  C->>A: POST /v1/chat/completions, model = customer-a
  A->>S: 요청에 adapter 표시를 붙여 대기열에 넣음
  S->>S: 실행 중 adapter 종류가 max_loras면 다른 adapter 요청은 대기
  S->>M: 이번 step에 필요한 adapter 목록
  M->>G: slot에 없으면 CPU 메모리에서 복사 (가장 오래 안 쓴 slot 교체)
  S->>G: batch와 토큰별 slot 번호
  G->>G: W·x 는 batch 전체, B·A·x 는 토큰별 slot으로 계산해 더함
  G-->>C: 응답
```

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| API 서버 | `model` 값이 등록된 adapter 이름이면 그 요청에 adapter 표시를 붙입니다. `/v1/models`는 base와 adapter를 함께 나열합니다 |
| Scheduler | 실행 중인 요청의 adapter 종류가 `max_loras`에 닿으면, 다른 adapter의 요청은 대기열에 두고 뒤의 요청을 먼저 살핍니다. base만 쓰는 요청은 이 규칙에 막히지 않습니다 |
| LoRA manager | CPU 메모리의 등록 목록(LRU, `max_cpu_loras`)과 GPU의 활성 목록(LRU, `max_loras`)을 관리합니다 |
| LoRA layer wrapper | base 출력에 토큰별 slot의 `B·A` 결과를 더합니다 |
| prefix cache | block hash에 adapter 이름과 경로가 들어가므로, adapter가 다르면 같은 prompt라도 KV cache를 공유하지 않습니다 |

## 실습

### 1. 장면 ④에서 결합 순서 관찰

**④ vLLM에서는** 탭을 엽니다. 9초짜리 한 주기가 요청 4건의 batch 하나이고, 위쪽 안내문이 네 단계를 차례로 알려 줍니다.

![vLLM 안에서 base 경로와 adapter 경로가 갈라졌다 합쳐지는 장면](../imgs/scene4-vllm.png)

1. 색이 있는 요청이 왼쪽에서 들어옵니다. 색은 `model` 필드에 적힌 adapter입니다.
2. 필요한 adapter가 GPU slot에 없으면 앞쪽 CPU 선반에서 판이 날아와 slot에 놓입니다. slot이 가득 차 있으면 가장 오래 쓰지 않은 판이 먼저 빠집니다.
3. 요청이 둘로 갈라집니다. 회색 상자는 base 블록을 batch 전체가 나란히 통과하는 `W·x`이고, 색 있는 작은 상자는 자기 색 판 위를 지나는 `B·A·x`입니다.
4. 두 상자가 합쳐져 응답으로 나갑니다.

3단계에서 회색 상자 네 개는 항상 한 줄로 움직이고, 색 상자만 서로 다른 판으로 흩어집니다. base 계산은 공유하고 adapter 계산만 요청별로 다르다는 점이 3번 문서에서 본 처리량 차이의 근거입니다.

### 2. `--max-loras`를 줄여 batch 제약 관찰

**--max-loras** 슬라이더를 1로 내립니다. slot이 하나라서 batch에 한 가지 색만 들어가고, 다른 색 요청은 입구에 반투명하게 남아 `slot 부족` 표시와 함께 다음 batch를 기다립니다. 기본값이 1이므로 `--max-loras`를 지정하지 않으면 multi-LoRA를 켜고도 3번 문서의 merge 방식처럼 adapter별로 batch가 나뉩니다. 4로 올리면 대기하는 요청이 사라집니다.

### 3. `vllm serve`로 adapter 연동 (미실습)

GPU 환경에서 실행하지 않은 단계입니다. 명령과 플래그는 공식 문서[1]에서 확인했고, 출력은 싣지 않았습니다.

base 모델을 띄우면서 adapter 두 개를 이름과 경로로 등록합니다. `--max-lora-rank`는 서빙할 adapter 중 가장 큰 rank에 맞춥니다. slot 버퍼를 layer마다 `max_loras × max_lora_rank` 크기로 미리 잡기 때문에, 크게 줄수록 쓰지 않는 GPU 메모리가 늘어납니다. adapter의 rank가 이 값을 넘으면 불러올 때 `ValueError`가 납니다.

```bash
vllm serve <base 모델 ID> \
  --enable-lora \
  --lora-modules customer-a=<adapter A 경로> customer-b=<adapter B 경로> \
  --max-loras 2 \
  --max-cpu-loras 8 \
  --max-lora-rank 8
```

등록 결과는 모델 목록으로 확인합니다. base 모델과 adapter 두 개가 각각 한 항목으로 나오고, adapter 항목의 `root`가 adapter 경로입니다.

```bash
curl -s http://localhost:8000/v1/models
```

요청에서 adapter를 고르는 방법은 `model` 값을 바꾸는 것이 전부입니다. base 모델 ID를 넣으면 adapter 없이 처리되고, 세 종류의 요청이 같은 서버에서 함께 batch됩니다.

```bash
curl -s http://localhost:8000/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model": "customer-a", "messages": [{"role": "user", "content": "안녕하세요"}]}'
```

서버를 재시작하지 않고 adapter를 추가하려면 환경 변수 `VLLM_ALLOW_RUNTIME_LORA_UPDATING=true`로 띄운 뒤 `/v1/load_lora_adapter`를 호출합니다. 공식 문서는 이 기능을 격리된 신뢰 환경 밖의 production에서 쓰지 말라고 경고합니다[1]. 경로를 받는 endpoint라서 외부에 열려 있으면 임의 가중치를 올릴 수 있기 때문입니다.

```bash
curl -s -X POST http://localhost:8000/v1/load_lora_adapter \
  -H 'Content-Type: application/json' \
  -d '{"lora_name": "customer-c", "lora_path": "<adapter C 경로>"}'
```

## 부록. 실무에서 얻는 것

- `--max-loras`는 "등록할 adapter 수"가 아니라 "동시에 실행 중일 수 있는 adapter 종류 수"입니다. adapter를 100개 등록해도 이 값이 1이면 한 번에 한 종류만 실행됩니다. 동시에 활성인 고객 수를 기준으로 정하고, 등록 수는 `--max-cpu-loras`와 동적 로딩으로 감당합니다.
- adapter를 쓰면 prefix cache 적중률이 내려갑니다. 모든 고객이 같은 system prompt를 써도 adapter가 다르면 KV cache를 따로 만듭니다. adapter 수가 늘면 처리량만이 아니라 cache 메모리도 함께 봐야 합니다.
- adapter 교체 시간은 3번 문서에서 0.05초로 가정했고, Punica 논문은 약 2ms라고 보고합니다[4]. vLLM에서의 실제 값과 unmerged 경로의 추가 지연은 측정하지 않았습니다. vLLM 문서는 "minimal overhead"라고만 적고 수치를 주지 않습니다. **확인 필요**: 자신의 모델, rank, `--max-loras`에서 base 요청과 adapter 요청의 TTFT와 처리량을 비교해야 합니다.

## 참고 문서

1. [vLLM 공식 문서: LoRA Adapters](https://docs.vllm.ai/en/latest/features/lora/)
2. [vLLM 소스 `vllm/lora/`, `vllm/v1/core/sched/scheduler.py`](https://github.com/vllm-project/vllm/tree/main/vllm/lora)
3. [S-LoRA: Serving Thousands of Concurrent LoRA Adapters (Sheng et al., 2023)](https://arxiv.org/abs/2311.03285)
4. [Punica: Multi-Tenant LoRA Serving (Chen et al., 2023)](https://arxiv.org/abs/2310.18547)
