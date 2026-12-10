# 3. 가중치 헤더로 레이어별 parameter 확인

## 이 시나리오의 목표

| 기능 | 쓰는 도구 | 입력 | 작업 | 달성할 것 |
| --- | --- | --- | --- | --- |
| 가중치를 내려받지 않고 레이어별 parameter 분포 계산 | `curl`, [inspect_weights.py](../scripts/inspect_weights.py) | safetensors 파일의 헤더 | 1~4 | tensor 이름과 shape로 레이어를 식별하고, MoE의 total과 active parameter를 계산해 모델명 표기와 대조한다 |

## safetensors 헤더의 구조와 한계

[2번 시나리오](2-config-inspection.md)의 `config.json`은 모델 구조만 기술합니다. 가중치 파일에는 그 구조대로 만들어진 tensor가 저장되어 있고, tensor마다 `model.layers.0.self_attn.q_proj.weight` 같은 이름이 붙어 있습니다. 이 이름은 PyTorch module tree의 경로이므로, 이름만 읽어도 어느 block의 어느 sublayer에 속한 tensor인지 알 수 있습니다.

Hugging Face의 표준 가중치 형식인 safetensors는 파일 맨 앞에 모든 tensor의 이름, dtype, shape를 JSON으로 적은 헤더를 둡니다. 파일 구조는 다음과 같습니다.

| 위치 | 내용 |
| --- | --- |
| 처음 8 byte | 헤더 길이 N (little-endian 정수) |
| 다음 N byte | JSON 헤더. tensor별 `dtype`, `shape`, `data_offsets` |
| 나머지 | tensor 값 |

HTTP range 요청으로 앞부분만 읽으면 수십 GB짜리 파일에서 수십 KB의 헤더만 가져올 수 있습니다. 이 방법으로는 tensor의 이름과 크기까지만 알 수 있으며, 값 자체나 router가 token마다 어떤 expert를 고르는지는 모델을 실행해야 관측할 수 있습니다. 그 부분은 [4번 시나리오](4-moe-routing-performance.md)에서 다룹니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| tensor 이름 | module tree 경로. `.`으로 구분된다 | `model.layers.0.block_sparse_moe.router.layer.weight` |
| shape | tensor의 차원. 모든 차원을 곱하면 parameter 수다 | `[32, 1024, 1024]` → 33,554,432 |
| dtype | 값 하나의 자료형 | `BF16`(bfloat16, 2 byte) |
| total parameter | 모든 tensor의 parameter 합. 메모리 사용량을 정한다 | 1,334,628,352 |
| active parameter | token 하나가 통과하는 parameter 합. token당 연산량을 정한다 | 428,658,688 |

## 헤더로 parameter 분포를 계산하는 이유

MoE 모델의 메모리 요구량은 total parameter로, token당 연산량은 active parameter로 정해집니다. total과 active의 차이는 전부 expert tensor에서 생기므로, 레이어 종류별 parameter 합을 구하지 않으면 active를 계산할 수 없습니다. model card가 이 값을 적어 주기도 하지만, 계산 근거를 직접 재현할 수 있어야 표기가 없는 모델이나 fine-tuning된 파생 모델에도 같은 판단을 적용할 수 있습니다.

| 방법 | 받는 데이터 | 한계 |
| --- | --- | --- |
| `config.json`의 값으로 공식 계산 | 수 KB | 계열마다 키의 의미가 달라 공식을 모델별로 만들어야 한다 |
| safetensors 헤더 집계 | 수십 KB ~ 수 MB | 양자화된 checkpoint는 shape가 원래 parameter 수와 다르다(부록 참고) |
| 모델 로드 후 `named_parameters()` 집계 | 가중치 전체 | 다운로드와 RAM이 필요하다 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| `curl -r` | range 요청으로 헤더 원문을 직접 확인 |
| `huggingface_hub.get_safetensors_metadata` | repo의 모든 safetensors 파일 헤더를 range 요청으로 수집 |
| `inspect_weights.py` | tensor 이름을 레이어 종류로 분류하고 parameter를 집계 |

## 흐름

tensor 이름 하나가 레이어 종류로 분류되어 active parameter 계산에 쓰이기까지의 과정입니다.

```mermaid
flowchart LR
  hdr["safetensors 헤더<br/>이름, shape"] --> cls["이름을 정규식으로 분류<br/>embedding, attention, router,<br/>expert, ffn, norm, lm_head"]
  cls --> sum["종류별 parameter 합"]
  cfg["config.json<br/>experts, top_k"] --> act
  sum --> act["active = total - expert<br/>+ expert × top_k / experts"]
```

## 실습

환경 준비는 [setup.md](setup.md)를 따르고, 명령은 `computer_science/ai/llm-layer-anatomy`에서 실행합니다.

### 1. curl range 요청으로 헤더 원문 확인

스크립트가 자동화하는 동작을 먼저 1건만 수동으로 수행합니다. 파일의 처음 8 byte를 받아 헤더 길이를 구합니다.

```bash
URL=https://huggingface.co/ibm-granite/granite-3.0-1b-a400m-instruct/resolve/main/model.safetensors
curl -sL -r 0-7 "$URL" | od -An -tu8
```

출력된 정수가 헤더 길이(byte)입니다.

```text
                26384
```

가중치 파일 전체는 2,669,283,096 byte인데 헤더는 26,384 byte입니다. 이어서 헤더 구간만 받아 앞쪽 tensor 3개를 출력합니다.

```bash
curl -sL -r 8-26391 "$URL" | python3 -c "
import json, sys
header = json.load(sys.stdin)
for name in list(header)[1:4]:
  print(name, header[name])
"
```

각 줄은 tensor 이름과 그 tensor의 dtype, shape, 파일 내 위치입니다.

```text
model.embed_tokens.weight {'dtype': 'BF16', 'shape': [49155, 1024], 'data_offsets': [0, 100669440]}
model.layers.0.block_sparse_moe.input_linear.weight {'dtype': 'BF16', 'shape': [32, 1024, 1024], 'data_offsets': [100669440, 167778304]}
model.layers.0.block_sparse_moe.output_linear.weight {'dtype': 'BF16', 'shape': [32, 1024, 512], 'data_offsets': [167778304, 201332736]}
```

첫 tensor는 `vocab_size 49155 × hidden_size 1024`인 token embedding입니다. 두 번째와 세 번째 tensor는 block 0의 MoE layer에 속하며, 맨 앞 차원 32가 2번 시나리오에서 확인한 `num_local_experts`와 같습니다. 이 모델은 expert 32개의 가중치를 tensor 하나에 쌓아 저장합니다.

### 2. MoE 모델의 레이어별 parameter와 active parameter 계산

같은 헤더를 스크립트로 전부 집계합니다. [classify()](../scripts/inspect_weights.py#L16-L33)는 tensor 이름을 정규식 규칙에 차례로 대조해 레이어 종류를 정하고, [print_active_params()](../scripts/inspect_weights.py#L75-L85)는 expert parameter 중 top-k 비율만 남겨 active를 계산합니다.

```bash
uv run scripts/inspect_weights.py ibm-granite/granite-3.0-1b-a400m-instruct
```

출력은 block 0의 tensor 목록, 레이어 종류별 집계, active parameter 계산 순서입니다.

```text
== block 0의 tensor ==
expert         model.layers.0.block_sparse_moe.input_linear.weight  [32, 1024, 1024]
expert         model.layers.0.block_sparse_moe.output_linear.weight  [32, 1024, 512]
router         model.layers.0.block_sparse_moe.router.layer.weight  [32, 1024]
norm           model.layers.0.input_layernorm.weight  [1024]
norm           model.layers.0.post_attention_layernorm.weight  [1024]
attention      model.layers.0.self_attn.k_proj.weight  [512, 1024]
attention      model.layers.0.self_attn.o_proj.weight  [1024, 1024]
attention      model.layers.0.self_attn.q_proj.weight  [1024, 1024]
attention      model.layers.0.self_attn.v_proj.weight  [512, 1024]

== 레이어 종류별 parameter ==
kind            tensors           params   share
expert               48    1,207,959,552   90.5%
attention            96       75,497,472    5.7%
embedding             1       50,334,720    3.8%
router               24          786,432    0.1%
norm                 49           50,176    0.0%
total                      1,334,628,352

experts=32, top_k=8
active params per token = total - expert + expert * 8/32 = 428,658,688 (32.1% of total)
```

block 0의 tensor 목록은 [1번 문서의 레이어 카탈로그](1-layer-map.md#레이어-카탈로그)와 그대로 대응합니다. `router.layer.weight`의 shape `[32, 1024]`는 `hidden_size` 1024 차원의 입력을 expert 32개에 대한 점수로 바꾸는 Linear 하나이고, kv head가 q head의 절반인 GQA이므로 `k_proj`와 `v_proj`의 출력 차원은 `q_proj`의 절반(512)입니다. `tie_word_embeddings: true`라서 embedding을 재사용하므로 `lm_head` tensor는 없습니다.

집계 결과에서 확인할 값은 2개입니다. total 1,334,628,352는 모델명의 `1b`에 해당하고, active 428,658,688은 `a400m`에 해당합니다. 계산 과정에서 expert가 total의 90.5%를 차지한다는 점도 드러납니다. router는 0.1%에 불과하므로 MoE가 추가하는 parameter 부담은 사실상 expert 수에서만 생깁니다.

### 3. dense 모델의 parameter 분포 비교

같은 계열의 dense 모델을 집계해 FFN이 차지하는 비중을 비교합니다.

```bash
uv run scripts/inspect_weights.py ibm-granite/granite-3.0-2b-instruct
```

`ffn` 행의 비중과 block 0의 `mlp.*` tensor를 2단계 출력과 비교합니다.

```text
== block 0의 tensor ==
norm           model.layers.0.input_layernorm.weight  [2048]
ffn            model.layers.0.mlp.down_proj.weight  [2048, 8192]
ffn            model.layers.0.mlp.gate_proj.weight  [8192, 2048]
ffn            model.layers.0.mlp.up_proj.weight  [8192, 2048]
norm           model.layers.0.post_attention_layernorm.weight  [2048]
attention      model.layers.0.self_attn.k_proj.weight  [512, 2048]
attention      model.layers.0.self_attn.o_proj.weight  [2048, 2048]
attention      model.layers.0.self_attn.q_proj.weight  [2048, 2048]
attention      model.layers.0.self_attn.v_proj.weight  [512, 2048]

== 레이어 종류별 parameter ==
kind            tensors           params   share
ffn                 120    2,013,265,920   76.4%
attention           160      419,430,400   15.9%
lm_head               1      100,669,440    3.8%
embedding             1      100,669,440    3.8%
norm                 81          165,888    0.0%
total                      2,634,201,088

dense FFN 모델이라 모든 parameter가 토큰마다 계산에 참여한다.
```

MoE 모델에서 `block_sparse_moe`가 있던 자리에 `mlp.gate_proj`, `mlp.up_proj`, `mlp.down_proj` 3개가 있습니다. SwiGLU 방식의 dense FFN이며, 나머지 tensor 구성은 MoE 모델과 같습니다. dense 모델에서도 FFN이 parameter의 76.4%를 차지합니다. MoE가 attention이 아닌 FFN을 대상으로 삼는 이유는 이 분포에 있습니다. parameter와 연산이 가장 많은 sublayer를 sparse하게 만들어야 연산량이 크게 줄어듭니다.

### 4. 모델명의 total, active 표기 검증

마지막으로 이름에 크기 표기가 있는 큰 모델 2개에 같은 계산을 적용합니다. 가중치는 각각 약 93GB와 61GB이지만 헤더만 읽으므로 수 초 안에 끝납니다. 출력에서 집계 부분만 옮겼습니다.

```bash
uv run scripts/inspect_weights.py mistralai/Mixtral-8x7B-v0.1
uv run scripts/inspect_weights.py Qwen/Qwen3-30B-A3B
```

`total`과 `active params per token`을 모델명의 표기와 대조합니다.

```text
# mistralai/Mixtral-8x7B-v0.1
kind            tensors           params   share
expert              768   45,097,156,608   96.6%
attention           128    1,342,177,280    2.9%
embedding             1      131,072,000    0.3%
lm_head               1      131,072,000    0.3%
router               32        1,048,576    0.0%
norm                 65          266,240    0.0%
total                     46,702,792,704

experts=8, top_k=2
active params per token = total - expert + expert * 2/8 = 12,879,925,248 (27.6% of total)

# Qwen/Qwen3-30B-A3B
kind            tensors           params   share
expert            18432   28,991,029,248   95.0%
attention           288      905,981,952    3.0%
lm_head               1      311,164,928    1.0%
embedding             1      311,164,928    1.0%
router               48       12,582,912    0.0%
norm                 97          198,656    0.0%
total                     30,532,122,624

experts=128, top_k=8
active params per token = total - expert + expert * 8/128 = 3,353,032,704 (11.0% of total)
```

Qwen3-30B-A3B는 total 30.5B, active 3.35B로 이름의 `30B`, `A3B`와 일치합니다. Mixtral-8x7B는 total이 46.7B입니다. FFN만 8배로 복제되고 attention, embedding, norm은 공유하므로 7B 모델 8개를 합친 56B보다 작습니다. token 하나가 통과하는 parameter는 12.9B이므로, 연산량 관점에서는 13B급 dense 모델에 가깝고 메모리 관점에서는 47B급 모델입니다.

tensor 수에서는 저장 방식의 차이도 확인됩니다. Granite MoE는 expert 32개를 tensor 하나에 쌓아 block당 expert tensor가 2개였지만, Qwen3 MoE는 expert마다 `mlp.experts.<번호>.gate_proj` 식으로 따로 저장해 expert tensor가 18,432개(48 block × 128 expert × 3)입니다. 구조는 같아도 이름 규칙은 구현체마다 다르므로, 새 계열을 분석할 때는 block 0의 tensor 목록부터 읽고 [분류 규칙](../scripts/inspect_weights.py#L16-L25)이 맞는지 확인해야 합니다.

## 부록. 실무에서 얻는 것

- 메모리 산정에는 total을, token당 연산량 추정에는 active를 씁니다. Qwen3-30B-A3B를 bfloat16으로 올리려면 30.5B × 2 byte인 약 61GB가 필요하며, active가 3B라는 사실은 필요한 메모리를 줄여 주지 않습니다.
- 양자화된 checkpoint는 헤더의 shape를 곱한 값이 parameter 수와 다릅니다. `openai/gpt-oss-20b`에 같은 스크립트를 실행하면 total이 11,956,805,184로 집계되어 model card의 21B와 맞지 않습니다. expert 가중치가 `mlp.experts.down_proj_blocks [32, 2880, 90, 16]`처럼 dtype `U8`인 4-bit 양자화 block으로 저장되어 byte 하나에 값 2개가 들어 있고, scale tensor가 별도로 집계되기 때문입니다. `down_proj_blocks`의 값 개수는 `32 × 2880 × 90 × 16 × 2 = 32 × 2880 × 2880`으로 복원됩니다. 헤더 집계를 쓰기 전에 1단계의 curl 헤더 조회로 dtype이 `BF16`이나 `F32` 같은 부동소수점인지 먼저 확인해야 합니다.
- 헤더 조회는 익명 요청으로도 가능하지만 Hugging Face는 IP 단위로 익명 다운로드 한도를 둡니다. CI처럼 여러 작업이 같은 IP를 쓰는 환경에서는 `HF_TOKEN`을 설정합니다. 증상은 [troubleshooting.md](troubleshooting.md)에 있습니다.

## 참고 문서

1. [safetensors - Format](https://huggingface.co/docs/safetensors/index#format)
2. [huggingface_hub - get_safetensors_metadata](https://huggingface.co/docs/huggingface_hub/package_reference/hf_api#huggingface_hub.HfApi.get_safetensors_metadata)
3. [Mixtral of Experts](https://arxiv.org/abs/2401.04088)
