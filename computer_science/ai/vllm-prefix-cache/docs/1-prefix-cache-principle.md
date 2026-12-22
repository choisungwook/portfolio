# 1. vLLM prefix cache 원리: block hash chain과 free queue

vLLM의 prefix cache는 앞에서부터 token이 같은 구간의 KV cache block을 다른 요청이 그대로 참조하게 하는 기능입니다. 이 문서는 vLLM 0.35.0 소스를 기준으로 그 동작을 block 단위로 정리하고, 요청 세 개로 hash chain이 갈라지는 지점을 확인합니다. 요청이 계속 들어올 때의 해석은 [2. 연속 유입 시뮬레이션](./2-continuous-arrival-simulation.md)에서 다룹니다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | prefix cache의 hit 판정, block 공유, eviction 순서 |
| 쓰는 도구 | `sim/engine.js` (vLLM `KVCacheManager` 동작을 옮긴 모델), node |
| 입력 | 48 token system prompt를 공유하는 요청 3개 |
| 작업 | 1. block hash 비교 → 2. hit token 수와 pool block id 확인 |
| 달성할 것 | "앞 block 하나가 다르면 뒤가 전부 빗나간다"를 hash 값으로 확인 |

## prefix cache가 하는 일과 하지 않는 일

Docker의 layer cache와 구조가 같습니다. Dockerfile의 앞 단계가 바뀌면 그 뒤 layer를 전부 다시 빌드하듯이, prompt의 앞 block이 바뀌면 그 뒤 block의 KV를 전부 다시 계산합니다. Transformer의 causal attention에서 어떤 token의 KV는 그 앞의 모든 token에 따라 정해지기 때문입니다. 그래서 재사용 단위는 "같은 문장"이 아니라 "처음부터 여기까지 같은 token 열"입니다.

오해하기 쉬운 경계는 세 가지입니다.

- 의미가 같은 문장을 찾지 않습니다. 공백 하나가 달라 token이 달라지면 그 지점부터 빗나갑니다.
- 응답을 저장하지 않습니다. 줄어드는 것은 prefill 계산이고, decode는 매번 실행합니다. 같은 prompt를 다시 보내도 마지막 token은 logit을 얻으려고 다시 계산합니다.
- 별도 저장소가 없습니다. cache는 실행 중인 요청이 쓰는 것과 같은 GPU KV block pool 안에 있고, 새 요청이 자리를 요구하면 지워집니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| block | KV cache를 나누는 고정 크기 단위. vLLM 0.35.0의 기본값은 64 token (`CacheConfig.DEFAULT_BLOCK_SIZE`) | 화면에서 경계가 잘 보이도록 16 token |
| block hash | `hash((부모 block hash, 이 block의 token, extra key))` | 요청 A의 첫 block `36744a` |
| hash chain | 부모 hash가 입력에 들어가 앞 block에 종속되는 구조 | A와 B는 3번째 block까지 같고 4번째에서 갈라짐 |
| extra key | hash에 함께 들어가는 값. LoRA, multimodal 입력, `cache_salt` | `cache_salt`는 첫 block에만 들어감 |
| ref_cnt | block을 참조하는 실행 중 요청 수 | A와 B가 공유한 block은 2 |
| free queue | `ref_cnt`가 0인 block의 doubly linked list. 앞에서부터 재할당 | hash가 남은 block은 뒤로, 없는 block은 앞으로 |
| eviction | hash를 가진 free block이 새 할당에 쓰이며 hash 표에서 빠지는 것 | 시나리오 2에서 관측 |

## prefix cache를 serving engine이 제공해야 하는 이유

LLM 요청은 앞부분이 겹칩니다. 같은 애플리케이션의 요청은 system prompt와 tool 정의가 같고, multi-turn 대화는 이전 턴 전체를 앞에 그대로 붙여 다시 보냅니다. prefix cache가 없으면 이 겹치는 구간을 요청마다 prefill합니다. [2번 문서의 측정](./2-continuous-arrival-simulation.md#3-prefix-caching-해제-후-같은-입력-비교)에서 300 token system prompt를 공유하는 입력을 cache 없이 처리하면 계산한 prompt token이 5.7배로 늘었습니다.

계산량만의 문제가 아닙니다. cache가 없으면 같은 내용의 block을 요청마다 따로 할당하므로 동시에 실행할 수 있는 요청 수가 KV block pool 크기에 먼저 막힙니다. 이 판정은 요청 사이의 block 참조 수를 아는 쪽만 할 수 있어서, client나 proxy가 아니라 block을 할당하는 engine 안에 있어야 합니다.

같은 목적의 다른 방법과는 재사용 조건과 위치가 다릅니다.

| 방법 | 재사용 조건 | 저장 위치 | 줄이는 것 |
|---|---|---|---|
| vLLM prefix cache | 앞에서부터 token이 같음 (자동) | GPU KV block pool | prefill 계산, KV 메모리 |
| provider의 명시적 prompt caching | client가 지정한 지점까지 같음 | provider 내부 | prefill 과금과 지연 |
| semantic cache | embedding 유사도 | 외부 저장소 | 추론 전체 (응답 재사용) |
| KV offloading (`--kv-offloading-backend` 등) | token이 같음 | CPU 메모리나 외부 저장소 | evict된 prefix의 재계산 |

## 컴포넌트 역할

| 컴포넌트 | vLLM 0.35.0 위치 | 역할 |
|---|---|---|
| `Request.block_hashes` | `vllm/v1/request.py` | 요청이 생성될 때와 token이 추가될 때 가득 찬 block의 hash를 계산해 보관 |
| `KVCacheManager` | `vllm/v1/core/kv_cache_manager.py` | hit 조회(`get_computed_blocks`), 할당(`allocate_slots`), 반납(`free`) |
| `FullAttentionManager` | `vllm/v1/core/single_type_kv_cache_manager.py` | `find_longest_cache_hit`: 첫 miss에서 멈추는 순차 조회 |
| `BlockPool` | `vllm/v1/core/block_pool.py` | hash → block 표, `ref_cnt`, free queue, eviction |
| `Scheduler` | `vllm/v1/core/sched/scheduler.py` | RUNNING 우선 스케줄, 자리가 없으면 preempt, 통계 기록 |

## 요청 하나가 block을 얻고 돌려주는 흐름

요청이 대기열에서 스케줄되어 끝날 때까지 `BlockPool`에서 일어나는 일입니다.

```mermaid
flowchart TD
    A["요청 도착: 가득 찬 block마다 hash 계산"] --> B["find_longest_cache_hit: 앞에서부터 hash 조회"]
    B -->|"hit"| C["touch: ref_cnt 증가, free queue에 있었다면 꺼냄"]
    B -->|"첫 miss에서 중단"| D["get_new_blocks: free queue 앞에서 꺼냄"]
    C --> D
    D -->|"꺼낸 block에 hash가 남아 있음"| E["eviction: hash 표에서 삭제"]
    D --> F["cache_full_blocks: 이번 step에 가득 찰 block의 hash 등록"]
    E --> F
    F --> G["prefill과 decode"]
    G --> H["free: 뒤 block부터 반납"]
    H -->|"hash 있음"| I["free queue 뒤에 추가: 가장 늦게 evict"]
    H -->|"hash 없음"| J["free queue 앞에 추가: 먼저 재사용"]
```

소스에서 확인한 동작 가운데 hit rate 해석에 영향을 주는 것은 다섯 가지입니다.

첫째, hit는 block 단위로만 인정됩니다. system prompt가 300 token이고 block이 16 token이면 288 token까지만 hit하고, 남은 12 token은 뒤의 질문과 같은 block에 들어가 hash가 달라집니다. block이 64 token이면 256 token까지만 hit합니다.

둘째, 마지막 token은 항상 다시 계산합니다. `get_computed_blocks`는 hit 길이의 상한을 `num_tokens - 1`로 둡니다. 완전히 같은 prompt를 다시 보내도 마지막 block은 새로 계산합니다.

셋째, hash는 할당 시점에 등록됩니다. `allocate_slots`가 끝에서 `cache_blocks`를 호출하므로, 앞 요청이 아직 실행 중이어도 그 block을 뒤 요청이 참조합니다. 요청이 끝나기를 기다리지 않습니다.

넷째, 생성한 token의 block도 등록됩니다. 응답이 block을 가득 채우면 그 block도 hash를 얻습니다. multi-turn의 다음 턴이 이전 응답 구간까지 hit하는 이유입니다.

다섯째, eviction 순서는 반납 순서가 정합니다. `free`는 요청의 block을 뒤에서부터 반납하고, hash가 있는 block은 free queue 뒤에 붙입니다. 그래서 오래전에 끝난 요청의 block이 먼저, 같은 요청 안에서는 뒤쪽 block이 먼저 지워집니다. 여러 요청이 공유하는 앞쪽 block은 마지막 참조가 끝날 때까지 queue에 들어가지 않아 가장 오래 남습니다.

## 실습

환경은 [setup](./setup.md)을 따릅니다. 명령은 `computer_science/ai/vllm-prefix-cache`에서 실행합니다.

### 1. 요청 3개의 block hash 비교

[`sim/demo-chain.js`](../sim/demo-chain.js)는 48 token system prompt 뒤에 서로 다른 질문을 붙인 요청 A와 B, 그리고 A의 맨 앞에 4 token을 덧붙인 요청 C를 차례로 engine에 넣습니다. hash 계산은 [`hashBlock`](../sim/engine.js#L44)이 하며, 부모 hash를 입력에 넣는 구조는 vLLM의 `hash_block_tokens`와 같습니다. hash 함수 자체는 vLLM의 SHA-256이 아니라 가벼운 32bit 함수 두 개라서 값은 vLLM과 다릅니다.

```bash
node sim/demo-chain.js
```

출력에서 `block hash` 열을 요청끼리 비교합니다.

```text
A: prompt 68 token | block hash 36744a 9ec2ee 16f81f 275c23 | hit 0 token, pool block 1,2,3,4,5
B: prompt 68 token | block hash 36744a 9ec2ee 16f81f b2e147 | hit 48 token, pool block 1,2,3,6,7
C: prompt 72 token | block hash c12e51 1bfd97 1e5e27 03c82d | hit 0 token, pool block 8,9,10,11,12
```

A와 B는 system prompt가 차지하는 앞 3 block의 hash가 같고, 질문이 시작되는 4번째 block에서 갈라집니다. C는 system prompt와 질문이 A와 같은데도 첫 block부터 hash가 다릅니다. 앞에 붙은 4 token이 block 경계를 밀어 첫 block의 token 구성이 달라졌고, 그 hash가 뒤 block의 입력으로 이어졌기 때문입니다.

### 2. hit token 수와 pool block id 확인

같은 출력의 `hit`과 `pool block` 열을 봅니다. B는 48 token을 hit했고 block id가 `1,2,3`으로 A와 같습니다. KV를 복사한 것이 아니라 같은 block을 참조한다는 뜻입니다. B가 새로 받은 block은 `6,7` 두 개뿐입니다. C는 hit가 0이고 block 5개를 모두 새로 받았습니다. A와 내용이 같은 68 token의 KV가 pool에 두 벌 생긴 셈입니다.

## 부록. 실무에서 얻는 것

- prompt template에서 요청마다 바뀌는 값(시각, 요청 ID, 사용자 이름)은 뒤에 둡니다. 맨 앞 4 token이 뒤 300 token의 재사용을 막습니다.
- hit rate의 상한은 block size가 정합니다. 공유 구간이 block 경계에 맞지 않으면 마지막 조각은 항상 다시 계산합니다. vLLM 0.35.0에는 조회 단위를 block보다 잘게 두는 `prefix_match_unit` 설정이 있으나 이 실습에서는 다루지 않았습니다.
- prefix cache는 0.35.0에서 text 생성 모델이면 기본으로 켜집니다(`--enable-prefix-caching`의 기본값이 모델 지원 여부를 따름). 끄는 옵션은 `--no-enable-prefix-caching`입니다.
- hit rate는 `vllm:prefix_cache_hits`를 `vllm:prefix_cache_queries`로 나눠 구합니다. 두 counter 모두 단위가 요청이 아니라 token입니다. 요청별 값은 `--enable-prompt-tokens-details`를 켜면 응답의 `usage.prompt_tokens_details.cached_tokens`에 나옵니다.
- tenant 사이에 block을 공유하지 않으려면 요청의 `cache_salt`를 tenant별로 다르게 줍니다. 응답 지연으로 다른 tenant의 prompt가 cache에 있는지 추정하는 것을 막는 용도이고, 그만큼 공유로 얻던 메모리 절감은 사라집니다.

## 참고 문서

1. [vLLM v0.35.0 Automatic Prefix Caching (design)](https://docs.vllm.ai/en/v0.35.0/design/prefix_caching/)
2. [vLLM v0.35.0 Automatic Prefix Caching (feature)](https://docs.vllm.ai/en/v0.35.0/features/automatic_prefix_caching/)
3. PyPI `vllm==0.35.0` wheel의 `vllm/v1/core/block_pool.py`, `kv_cache_manager.py`, `single_type_kv_cache_manager.py`, `kv_cache_utils.py`
