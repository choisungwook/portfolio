# 2. 연속 유입 시뮬레이션: 계속 들어오는 요청을 prefix cache 관점에서 해석

요청 하나의 hit는 [1번 문서](./1-prefix-cache-principle.md)의 hash chain으로 설명됩니다. 요청이 계속 들어오면 질문이 바뀝니다. 지금 pool에 어떤 prefix가 남아 있는지, 누가 그것을 밀어내는지, 그 결과 대기열이 어떻게 변하는지를 봐야 합니다. 이 문서는 외부 API 없이 browser에서 도는 3D 시뮬레이션으로 그 상태를 관찰하고, 같은 입력을 cache on과 off로 흘려 수치를 비교합니다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 요청이 연속으로 도착할 때의 block 공유, eviction, 대기열 변화 |
| 쓰는 도구 | `sim/index.html` (3D 화면), `sim/run-scenarios.js` (수치), `verify/` (실제 vLLM 대조) |
| 입력 | Poisson 도착하는 요청 흐름 5종 |
| 작업 | 1~2. 화면 읽기 → 3~4. cache on/off와 부하 → 5~8. 입력 모양별 해석 → 9. vLLM 대조 |
| 달성할 것 | hit rate를 결정하는 요인을 입력 모양, pool 크기, block size로 나눠 설명 |

## 시뮬레이션이 다루는 것과 다루지 않는 것

시뮬레이션은 token 값을 계산하지 않습니다. KV block의 bookkeeping, 즉 어느 요청이 어느 block을 참조하고 어느 block이 hash를 가지며 free queue가 어떤 순서인지만 vLLM과 같은 규칙으로 움직입니다. 9단계에서 이 부분이 실제 `KVCacheManager`와 block id까지 일치하는지 대조합니다.

시간은 실제 지연이 아닙니다. 단위는 scheduler가 한 번 도는 `step`이고, 한 step에 계산하는 token 수를 `max_num_batched_tokens`로 제한해 prefill이 길수록 여러 step이 걸리게 했습니다. 그래서 TTFT 수치는 "몇 step 뒤에 첫 token이 나왔는가"이고, 조건 사이의 상대 비교에만 씁니다. 밀리초 단위 지연은 GPU에서 측정해야 하며 [LLM 서빙 Ch.5-6의 prefix caching 실습](../../study-llmserving/ch5-6/docs/handson/09-prefix-caching.md)이 그 측정을 다룹니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| step | scheduler 1회 반복. 실행 중인 요청마다 token 하나를 생성 | 기본 속도 6 step/초 |
| 도착률 | step당 평균 도착 요청 수 (Poisson) | 기본 0.2 |
| hit rate | hit token ÷ 조회 token. `vllm:prefix_cache_hits` ÷ `vllm:prefix_cache_queries`와 같은 정의 | `shared-system`에서 82.1% |
| 계산한 prompt token | prefill로 실제 계산한 token 합 | cache on 22,532, off 127,501 |
| preemption | block이 모자라 실행 중인 요청의 block을 회수하고 대기열 맨 앞으로 되돌리는 것 | cache off에서 5회 |
| 비교 engine | 같은 요청을 같은 step에 받되 prefix caching 설정만 반대인 두 번째 engine | 화면 오른쪽 표의 둘째 열 |

## 컴포넌트 역할

| 파일 | 역할 |
|---|---|
| [`sim/engine.js`](../sim/engine.js) | block pool, hash chain, free queue, scheduler 한 step. browser와 node가 같은 파일을 사용 |
| [`sim/index.html`](../sim/index.html) | engine 상태를 Canvas 2D에 3D로 투영. 외부 library와 network 요청 없음 |
| [`sim/run-scenarios.js`](../sim/run-scenarios.js) | 시나리오별 cache on/off, 도착률, pool 크기, block size 비교표 출력 |
| [`sim/engine.test.js`](../sim/engine.test.js) | 매 step 뒤 `ref_cnt`, free queue, hash 표가 서로 맞는지 검사 |
| [`verify/compare_vllm.py`](../verify/compare_vllm.py) | engine의 연산 기록을 실제 vLLM `KVCacheManager`에 재생해 대조 |

## scheduler 한 step의 흐름

[`tick`](../sim/engine.js#L380)이 한 step에 하는 일이며, 순서는 vLLM `Scheduler.schedule`을 따릅니다.

```mermaid
flowchart TD
    A["새 요청을 WAITING에 추가"] --> B["RUNNING 요청부터 token 예산 배정"]
    B -->|"block 부족"| C["가장 늦게 들어온 RUNNING 요청을 preempt"]
    C --> B
    B --> D{"이번 step에 preempt가 있었는가"}
    D -->|"예"| G["forward: 예약한 token 계산"]
    D -->|"아니오"| E["WAITING 맨 앞 요청의 prefix cache 조회"]
    E --> F{"prompt 전체가 들어갈 block이 있는가"}
    F -->|"예"| H["hit block 참조, 나머지 할당, hash 등록"]
    F -->|"아니오"| G
    H --> E
    H --> G
    G --> I["끝까지 계산한 요청은 token 1개 생성, 완료되면 block 반납"]
```

WAITING 요청을 받을 때 prompt 전체가 들어갈 자리를 요구하는 조건은 vLLM의 `scheduler_reserve_full_isl` 기본값(`True`)에 해당합니다.

## 실습

환경은 [setup](./setup.md)을 따릅니다. 명령은 `computer_science/ai/vllm-prefix-cache`에서 실행합니다. 수치는 모두 seed 1, pool 192 block, block 16 token, `max_num_seqs` 16, `max_num_batched_tokens` 256 기준이며 다시 실행해도 같은 값이 나옵니다.

### 1. 시뮬레이션 화면의 세 영역 확인

`sim/index.html`을 열면 `공통 system prompt + 요청마다 다른 질문` 입력이 바로 흐르기 시작합니다. 아래 그림은 150 step 지점입니다.

![shared-system 시나리오의 150 step 화면](../imgs/1-shared-system.jpg)

- 바닥의 격자가 GPU KV block pool입니다. 상자 하나가 block 하나이고, 높이는 `ref_cnt`, 색은 담긴 token의 종류입니다. 납작하고 어두운 색 block은 `ref_cnt`가 0이지만 hash가 남아 다시 hit할 수 있는 block입니다.
- 뒤쪽 벽이 요청별 block table입니다. 한 줄이 요청 하나, 한 칸이 block 하나이며, 초록 테두리가 cache hit한 block입니다. prefix가 같은 요청은 같은 열에 같은 색이 쌓입니다.
- 아래 띠가 free queue입니다. 왼쪽 끝 block이 다음 할당에 쓰이고, 그 block에 색이 있으면 그 순간 evict됩니다.

처음에는 지표 세 개(hit rate, 계산한 token, 대기 중인 요청)와 선택된 요청의 해석 한 문장만 보입니다. 도착률과 vLLM 설정 slider, 나머지 지표, 요청의 block별 구성은 왼쪽의 **자세히 보기**를 켜면 나옵니다. 이후 단계에서 slider를 쓰거나 세부 지표를 볼 때는 이 항목을 켠 상태입니다.

초록 점은 pool에서 요청으로 올라가는 재사용이고, 주황 점은 요청에서 pool로 내려가는 새 할당입니다. 빨간 고리는 eviction입니다.

### 2. 요청 하나를 골라 hit 경계 확인

가장 최근에 스케줄된 요청이 자동으로 선택되고, 오른쪽 아래에 해석이 나옵니다. 요청 줄을 클릭하면 그 요청으로 고정됩니다. **자세히 보기**를 켜면 hit가 멈춘 위치까지 나옵니다.

```text
r24 · running
prompt 350 token = 22 block. 앞 18 block(288 token, 82%)은 pool에 있던 block을 그대로 참조하고, 나머지 62 token만 prefill했습니다.
hit가 멈춘 곳: block 18 (system). 이 block의 hash가 pool에 없어 뒤는 전부 새로 계산합니다.
```

system prompt는 300 token인데 hit는 288 token에서 멈춥니다. 19번째 block에 system prompt의 마지막 12 token과 질문의 첫 4 token이 함께 들어가 요청마다 hash가 달라지기 때문입니다. pool에서 파란 block 18개가 유독 높게 서 있는 것은 실행 중인 요청 전부가 그 block을 참조하고 있어서입니다.

### 3. prefix caching 해제 후 같은 입력 비교

화면 오른쪽 표는 같은 요청을 같은 step에 받은 두 engine의 값입니다. **prefix caching 켜기**를 끄면 주 화면이 cache off로 바뀌고, pool에서 같은 색 block이 요청 수만큼 따로 생기는 것이 보입니다. 2000 step을 끝까지 돌린 수치는 [`run-scenarios.js`](../sim/run-scenarios.js)로 얻습니다.

```bash
node sim/run-scenarios.js
```

`shared-system` 구간의 출력을 표로 옮기면 다음과 같습니다.

| 조건 | 완료 | hit rate | 계산한 prompt token | TTFT 평균 (step) | TTFT p95 (step) | eviction | preemption |
|---|---|---|---|---|---|---|---|
| cache on | 360/360 | 82.1% | 22,532 | 1.01 | 1 | 1,745 | 0 |
| cache off | 360/360 | 0.0% | 127,501 | 3.29 | 10 | 0 | 5 |

계산한 prompt token이 5.7배 차이 납니다. cache off에서 preemption이 5회 생긴 점도 봐야 합니다. 요청 하나가 prompt와 응답을 합쳐 약 24 block을 혼자 쓰므로 8개를 동시에 실행하면 192 block이 찹니다. cache on에서는 앞 18 block을 모두가 함께 쓰고 요청마다 5~7 block만 더 받습니다. cache on의 eviction 1,745회는 끝난 요청이 남긴 질문과 응답 block이 재할당된 횟수이며, 다시 쓰일 일이 없던 block이라 hit rate에 영향이 없습니다.

### 4. 도착률을 올려 포화 지점 비교

같은 출력의 `도착률을 올릴 때` 구간입니다. 화면에서는 **도착률** slider로 같은 변화를 봅니다.

| 도착률 | 조건 | TTFT 평균 (step) | TTFT p95 (step) | 평균 대기 요청 | 모든 요청이 끝난 step |
|---|---|---|---|---|---|
| 0.1 | cache on | 1.01 | 1 | 0.00 | 2,025 |
| 0.1 | cache off | 2.07 | 3 | 0.00 | 2,026 |
| 0.2 | cache on | 1.01 | 1 | 0.00 | 2,038 |
| 0.2 | cache off | 3.29 | 10 | 0.23 | 2,039 |
| 0.3 | cache on | 1.09 | 1 | 0.02 | 2,035 |
| 0.3 | cache off | 138.99 | 317 | 33.15 | 2,367 |
| 0.4 | cache on | 2.05 | 9 | 0.38 | 2,042 |
| 0.4 | cache off | 492.33 | 1,000 | 116.43 | 3,108 |

cache off는 0.2와 0.3 사이에서 무너집니다. 0.3에서 TTFT 평균이 139 step으로 뛰는 것은 prefill이 느려서가 아니라 block이 없어 대기열에서 기다리기 때문입니다. 도착이 처리보다 빨라 대기열이 계속 자라므로 이 값은 실행 길이에 따라 더 커집니다. cache on은 0.4에서도 대기가 거의 없습니다. 이 입력에서 prefix cache의 효과는 prefill 단축보다 동시 실행 가능 수를 늘린 쪽이 더 큽니다.

### 5. multi-turn: 다른 세션이 끼어들어도 이전 턴이 남는 조건

**입력 흐름**을 `여러 세션의 multi-turn 대화가 번갈아 도착`으로 바꿉니다. 6개 세션이 턴을 이어 가고, 다음 턴의 prompt는 이전 턴의 prompt와 응답을 그대로 앞에 둡니다.

![multi-turn 시나리오의 300 step 화면](../imgs/2-multi-turn.jpg)

```text
r23 · running · 세션 1 4번째 턴
prompt 391 token = 25 block. 앞 22 block(352 token, 90%)은 pool에 있던 block을 그대로 참조하고, 나머지 39 token만 prefill했습니다.
구성(token): system 150 → user 1 36 → assistant 1 54 → user 2 18 → assistant 2 36 → user 3 32 → assistant 3 28 → user 4 37
```

4번째 턴이 3번째 응답 구간까지 hit했습니다. 이전 턴이 끝난 뒤 그 block은 `ref_cnt` 0으로 free queue에 들어갔지만 hash가 남아 있었고, 그 사이 다른 세션의 요청이 queue 앞쪽의 빈 block만 가져갔기 때문입니다. 2000 step 수치는 hit rate 88.8%, 계산한 prompt token 6,349(cache off 57,076)입니다.

조건이 깨지는 모습은 **KV block 수**를 96으로 줄이면 보입니다. free queue 띠가 짧아지고, 한 세션이 생각하는 동안 다른 세션의 할당이 그 세션의 이력 block까지 도달해 빨간 고리가 뜹니다. 이력 block이 지워진 세션의 다음 턴은 남아 있는 앞부분까지만 hit하고 그 뒤 이력을 다시 계산합니다. 2000 step 기준 hit rate가 192 block에서 88.8%, 128 block에서 82.4%, 96 block에서 65.1%로 내려갑니다. multi-turn의 hit는 "같은 서버로 다시 왔는가"만이 아니라 "턴 사이에 들어온 다른 요청의 할당량이 free queue 길이보다 짧았는가"로 정해집니다.

pool을 96보다 더 줄인 값은 이 해석에 쓰지 않습니다. 입력 흐름은 cache on과 off에 같은 요청을 주려고 engine 상태를 보지 않고 다음 턴의 도착 시점을 정합니다. pool 64에서는 대기가 길어져 140개 턴 가운데 34개가 이전 턴의 응답이 끝나기 전에 도착했고, 이 경우의 miss는 eviction이 아니라 아직 계산되지 않은 응답 때문입니다. pool 96 이상의 cache on에서는 그런 턴이 0건이었습니다.

### 6. dynamic-head: 맨 앞 4 token이 만드는 0% hit

입력 흐름을 `prompt 맨 앞에 요청마다 바뀌는 값`으로 바꿉니다. 3단계와 같은 300 token system prompt를 쓰지만 그 앞에 요청마다 다른 4 token이 붙습니다. 벽의 모든 줄에서 초록 테두리가 사라지고, 분홍색 첫 block 뒤로 같은 파란색 block이 요청마다 따로 할당됩니다.

| 조건 | hit rate | 계산한 prompt token | TTFT p95 (step) | eviction | preemption |
|---|---|---|---|---|---|
| cache on | 0.0% | 127,517 | 10 | 8,300 | 7 |
| cache off | 0.0% | 129,733 | 10 | 0 | 7 |

cache를 켜도 결과가 cache off와 같습니다. pool은 다시 쓰이지 않을 hash로 가득 차고 eviction만 8,300회 일어납니다. cache on의 계산량이 조금 적은 것은 preempt된 요청이 다시 스케줄될 때 자기가 남긴 block을 hit했기 때문입니다.

### 7. many-tenants: pool 크기가 hit rate를 정하는 구간

입력 흐름을 `system prompt가 다른 tenant 12개`로 바꿉니다. tenant마다 250 token system prompt가 다르고 요청 빈도는 Zipf 분포를 따릅니다.

![many-tenants 시나리오의 200 step 화면](../imgs/3-many-tenants.jpg)

free queue 띠에 여러 파란 계열 색이 섞여 있습니다. 각 색이 서로 다른 tenant의 system prompt이고, 왼쪽에 있을수록 먼저 지워집니다. 자주 오는 tenant의 block은 계속 참조되어 queue에 잘 들어오지 않고, 드물게 오는 tenant의 block이 왼쪽 끝까지 밀려 evict됩니다. 그 tenant의 다음 요청은 250 token을 처음부터 계산합니다. **KV block 수**를 바꿔 가며 본 수치는 다음과 같습니다.

| pool (block) | hit rate | 계산한 prompt token | TTFT 평균 (step) | eviction | preemption |
|---|---|---|---|---|---|
| 64 | 34.9% | 74,117 | 713.25 | 5,106 | 70 |
| 96 | 45.2% | 62,118 | 57.55 | 4,318 | 48 |
| 128 | 52.6% | 53,055 | 3.06 | 3,725 | 15 |
| 192 | 62.7% | 41,512 | 1.27 | 2,943 | 0 |
| 256 | 69.9% | 33,416 | 1.15 | 2,373 | 0 |
| 384 | 74.8% | 28,072 | 1.09 | 1,911 | 0 |

입력은 여섯 줄 모두 같습니다. `shared-system`의 hit rate는 pool 크기와 무관하게 82%였지만, prefix 종류가 많은 이 입력에서는 pool이 커질수록 hit rate가 오릅니다. 12개 tenant의 system prompt를 모두 담으려면 180 block이 필요하고, 실행 중인 요청이 쓰는 block을 빼고 그만큼이 남아야 하기 때문입니다. hit rate가 낮을 때 prompt template보다 KV cache 메모리를 먼저 의심해야 하는 경우입니다.

### 8. cache-salt와 block size: 공유 범위를 바꾸는 두 설정

입력 흐름을 `같은 prompt, tenant별 cache_salt`로 바꾸면 세 tenant가 같은 system prompt를 쓰는데도 pool에 높은 block 줄이 세 벌 생깁니다. `cache_salt`가 첫 block의 hash에 들어가 chain 전체가 tenant별로 갈라지기 때문입니다([`_updateHashes`](../sim/engine.js#L208)). hit rate는 82.1%로 `shared-system`과 같습니다. salt가 같은 요청끼리는 여전히 공유하므로 hit rate는 그대로이고, 늘어난 것은 같은 내용을 세 벌 들고 있는 메모리입니다.

block size의 영향은 `run-scenarios.js` 출력의 마지막 구간에 있습니다. 화면에서는 **block size**를 바꾸면서 **KV block 수**를 함께 줄여 token 용량을 맞춥니다.

| block size | pool (block) | hit rate | 계산한 prompt token | eviction |
|---|---|---|---|---|
| 16 | 192 | 82.1% | 22,532 | 1,745 |
| 32 | 96 | 82.1% | 22,532 | 782 |
| 64 | 48 | 73.0% | 34,020 | 489 |

300 token system prompt는 16과 32에서 288 token까지 hit하고, 64에서는 256 token까지만 hit합니다. vLLM 0.35.0의 기본 block size가 64이므로 공유 구간의 길이를 64의 배수 근처로 맞추는지에 따라 hit rate가 이만큼 달라집니다.

### 9. 실제 vLLM KVCacheManager와 block 단위 대조

지금까지의 해석은 engine이 vLLM과 같게 움직인다는 전제에 서 있습니다. [`verify/run.sh`](../verify/run.sh)는 engine이 수행한 연산(요청 추가, 할당, token 추가, 반납)을 JSON으로 내보내고, [`compare_vllm.py`](../verify/compare_vllm.py#L46)가 그 연산을 vLLM 0.35.0의 `KVCacheManager`에 같은 순서로 호출합니다. 대조하는 값은 조회가 돌려준 hit token 수와, 할당 뒤 요청이 가진 block id 목록입니다. [setup의 대조 환경](./setup.md#vllm-대조-환경-설치-선택)이 필요합니다.

```bash
bash verify/run.sh
```

시나리오 5개를 pool 크기 3가지(block 16)와 block 64로 돌린 20건이 모두 `OK`로 끝납니다. 출력의 앞 4줄입니다.

```text
OK cache-salt     blocks=192  block_size=16  lookup=85 alloc=2795 refused=0
OK cache-salt     blocks=48   block_size=64  lookup=85 alloc=2795 refused=0
OK cache-salt     blocks=64   block_size=16  lookup=98 alloc=2810 refused=13
OK cache-salt     blocks=96   block_size=16  lookup=96 alloc=2798 refused=11
```

`alloc`은 block id 목록이 순서까지 일치한 할당 횟수이고, `refused`는 block이 모자라 engine과 vLLM이 똑같이 할당을 거절한 횟수입니다. block id가 일치하려면 free queue의 순서가 같아야 하므로, hit 판정뿐 아니라 반납 순서와 eviction 순서까지 같다는 뜻입니다.

대조 범위에는 한계가 있습니다. 대조한 대상은 `KVCacheManager`이고, 어떤 요청을 언제 스케줄하고 preempt할지는 engine의 [`tick`](../sim/engine.js#L380)이 정한 순서를 그대로 재생했습니다. vLLM `Scheduler` 전체를 구동한 것이 아니므로 priority scheduling, watermark, speculative decoding처럼 engine이 옮기지 않은 정책은 범위 밖입니다.

## 부록. 실무에서 얻는 것

- hit rate가 낮을 때 원인은 세 갈래입니다. prompt 앞부분이 요청마다 다르거나(6단계), prefix 종류에 비해 pool이 작거나(7단계), 공유 구간이 block 경계에 못 미칩니다(8단계). 6단계는 eviction이 많은데 hit가 0이고, 7단계는 pool을 키우면 hit가 오른다는 점으로 구분합니다.
- prefix cache의 이득을 TTFT로만 재면 절반을 놓칩니다. 4단계에서 cache off가 무너진 원인은 prefill 시간이 아니라 block 부족으로 인한 대기였습니다. `vllm:num_requests_waiting`과 `vllm:kv_cache_usage_perc`를 hit rate와 함께 봐야 하는 이유입니다.
- `vllm:kv_cache_usage_perc`가 낮다고 cache가 비어 있는 것은 아닙니다. 이 값은 free queue에 있는 block을 빈 것으로 세므로, hash를 가진 채 대기 중인 block은 사용량에 잡히지 않습니다.
- replica가 여럿이면 이 화면의 pool이 replica마다 따로 있습니다. 같은 세션의 다음 턴이 다른 replica로 가면 5단계의 hit는 생기지 않습니다. prefix를 보고 replica를 고르는 routing은 이 실습의 범위 밖입니다.

## 참고 문서

1. [vLLM v0.35.0 Automatic Prefix Caching (design)](https://docs.vllm.ai/en/v0.35.0/design/prefix_caching/)
2. PyPI `vllm==0.35.0` wheel의 `vllm/v1/core/sched/scheduler.py`, `vllm/v1/core/block_pool.py`, `vllm/v1/metrics/loggers.py`
