# 2. config.json으로 레이어 구성 확인

## 이 시나리오의 목표

| 기능 | 쓰는 도구 | 입력 | 작업 | 달성할 것 |
| --- | --- | --- | --- | --- |
| 가중치 없이 모델의 레이어 구성 판별 | `curl`, [inspect_config.py](../scripts/inspect_config.py) | Hugging Face repo의 `config.json` | 1~3 | dense와 MoE를 구분하고 block 수, attention 변형, expert 수, top-k를 읽는다 |

## config.json의 역할과 한계

Hugging Face의 모델 repo에는 가중치 파일과 함께 `config.json`이 있습니다. 이 파일은 `transformers`가 가중치를 읽기 전에 모델 클래스를 조립하는 데 쓰는 설계도이며, [1번 문서](1-layer-map.md#레이어-카탈로그)의 레이어마다 개수와 크기를 정하는 hyperparameter가 들어 있습니다. 수 KB짜리 파일이므로 수십 GB의 가중치를 받지 않고도 "이 모델의 FFN이 dense인지 MoE인지", "KV cache가 얼마나 커질지"를 먼저 판단할 수 있습니다.

`config.json`은 구조만 기술합니다. parameter가 레이어별로 얼마나 분포하는지는 계산해야 알 수 있고, 양자화 여부나 tensor 이름은 나타나지 않습니다. 그 부분은 [3번 시나리오](3-weight-inspection.md)에서 가중치 헤더로 확인합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| `architectures` | 가중치를 올릴 `transformers` 클래스 이름 | `GraniteMoeForCausalLM` |
| `num_hidden_layers` | block 수 | `24` |
| `hidden_size` | `d_model`. block 사이를 흐르는 벡터의 차원 | `1024` |
| `num_attention_heads` / `num_key_value_heads` | q head 수와 kv head 수. 다르면 GQA다 | `16` / `8` |
| `intermediate_size` | FFN 내부 차원. MoE에서는 모델 계열에 따라 expert 하나의 내부 차원이다 | `512` |
| `num_local_experts` | block마다 있는 expert 수. 계열에 따라 `num_experts`, `n_routed_experts`로 적는다 | `32` |
| `num_experts_per_tok` | token마다 router가 선택하는 expert 수(top-k) | `8` |
| `router_aux_loss_coef` | 학습 시 expert 사용량을 고르게 만드는 보조 loss의 가중치 | `0.0` |

## config를 먼저 읽는 이유

모델 이름만으로는 구조를 알 수 없습니다. `Mixtral-8x7B`는 이름대로 계산하면 7B × 8인 56B이지만 parameter는 46.7B이고, `Qwen3-30B-A3B`와 `granite-3.0-1b-a400m`은 표기 규칙도 서로 다릅니다. 반면 serving 용량을 산정하려면 메모리를 정하는 total parameter와 연산량을 정하는 active parameter를 구분해야 하고, 그 구분에 필요한 값이 expert 수와 top-k입니다.

같은 정보를 얻는 방법을 비교하면 다음과 같습니다.

| 방법 | 받는 데이터 | 알 수 있는 것 | 한계 |
| --- | --- | --- | --- |
| model card 읽기 | 없음 | 제작사가 요약한 total, active 수치 | 표기 형식이 제각각이고 누락되는 항목이 많다 |
| `config.json` 조회 | 수 KB | 레이어 종류와 hyperparameter 전부 | parameter 분포는 직접 계산해야 한다 |
| 모델 로드 후 `print(model)` | 가중치 전체 | module tree와 parameter 수 | 수십 GB 다운로드와 그만큼의 RAM이 필요하다 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| Hugging Face Hub | `https://huggingface.co/<repo>/resolve/main/config.json` 경로로 파일 제공 |
| `curl` | config 원문 1건 확인 |
| `inspect_config.py` | 여러 repo의 config를 받아 레이어 관련 키만 한 표로 정렬 |

## 흐름

스크립트가 repo ID를 받아 표 한 행을 만들기까지의 과정입니다.

```mermaid
flowchart LR
  repo["repo ID"] --> dl["hf_hub_download<br/>config.json"]
  dl --> keys{"expert 수 키가<br/>있는가"}
  keys -- "있음" --> moe["ffn = MoE<br/>experts, top_k 기록"]
  keys -- "없음" --> dense["ffn = dense"]
  moe --> row["표 한 행"]
  dense --> row
```

## 실습

환경 준비는 [setup.md](setup.md)를 따르고, 명령은 `computer_science/ai/llm-layer-anatomy`에서 실행합니다.

### 1. curl로 config.json 원문에서 MoE 관련 키 확인

스크립트를 쓰기 전에 원문 1건을 직접 읽어 어떤 키가 있는지 확인합니다. 대상은 4번 시나리오에서 CPU에 올릴 `granite-3.0-1b-a400m-instruct`이며, 레이어 구성과 관련된 키만 추려 출력합니다.

```bash
curl -sL https://huggingface.co/ibm-granite/granite-3.0-1b-a400m-instruct/resolve/main/config.json \
  | grep -E 'architectures|Granite|hidden_size|intermediate_size|num_|tie_word|router'
```

출력에서 expert와 head 수를 정하는 키를 확인합니다.

```text
  "architectures": [
    "GraniteMoeForCausalLM"
  "hidden_size": 1024,
  "intermediate_size": 512,
  "num_attention_heads": 16,
  "num_experts_per_tok": 8,
  "num_hidden_layers": 24,
  "num_key_value_heads": 8,
  "num_local_experts": 32,
  "output_router_logits": false,
  "router_aux_loss_coef": 0.0,
  "tie_word_embeddings": true,
```

`num_local_experts`와 `num_experts_per_tok`가 있으므로 이 모델의 FFN sublayer는 MoE입니다. block 24개마다 expert가 32개 있고 token마다 그중 8개가 선택됩니다. `num_attention_heads`가 16인데 `num_key_value_heads`가 8이므로 attention은 GQA이고, `tie_word_embeddings`가 `true`이므로 LM head는 embedding과 가중치를 공유합니다.

### 2. 같은 계열의 dense 모델과 MoE 모델 비교

MoE 때문에 생기는 키는 같은 제작사의 dense 모델과 비교해 확인합니다. [inspect_config.py](../scripts/inspect_config.py#L31-L47)는 config에서 레이어 관련 키만 뽑아 한 행으로 만들며, expert 수 키가 하나라도 있으면 `ffn` 열을 MoE로 표시합니다.

```bash
uv run scripts/inspect_config.py Qwen/Qwen3-8B Qwen/Qwen3-30B-A3B
```

`ffn`, `experts`, `top_k`, `ffn_dim` 열이 2개 모델에서 어떻게 다른지 확인합니다.

```text
model               architecture         blocks  d_model  heads(q/kv)  ffn    experts  top_k  ffn_dim  act
Qwen/Qwen3-8B       Qwen3ForCausalLM     36      4096     32/8         dense  -        -      12288    silu
Qwen/Qwen3-30B-A3B  Qwen3MoeForCausalLM  48      2048     32/4         MoE    128      8      768      silu
```

2개 모델은 block, attention, activation의 구성 방식이 같고 FFN 자리만 다릅니다. dense 모델은 내부 차원 12288짜리 FFN 하나를 쓰고, MoE 모델은 내부 차원 768짜리 expert 128개를 두고 8개만 계산합니다. expert 하나는 작게 만들고 개수를 늘려 total parameter를 키우는 설계이며, 그 결과가 모델 이름의 30B(total)와 A3B(active 3B)입니다. 이 수치는 3번 시나리오에서 직접 계산합니다.

### 3. 제작사별 MoE 구성 비교

MoE 모델 5개와 dense 모델 1개를 한 표로 놓고 계열마다 expert 구성이 얼마나 다른지 확인합니다.

```bash
uv run scripts/inspect_config.py \
  ibm-granite/granite-3.0-2b-instruct \
  ibm-granite/granite-3.0-1b-a400m-instruct \
  mistralai/Mixtral-8x7B-v0.1 \
  Qwen/Qwen3-30B-A3B \
  deepseek-ai/DeepSeek-V3 \
  openai/gpt-oss-20b
```

모델마다 `experts`와 `top_k`의 비율이 다릅니다.

```text
model                                      architecture           blocks  d_model  heads(q/kv)  ffn    experts  top_k  ffn_dim  act
ibm-granite/granite-3.0-2b-instruct        GraniteForCausalLM     40      2048     32/8         dense  -        -      8192     silu
ibm-granite/granite-3.0-1b-a400m-instruct  GraniteMoeForCausalLM  24      1024     16/8         MoE    32       8      512      silu
mistralai/Mixtral-8x7B-v0.1                MixtralForCausalLM     32      4096     32/8         MoE    8        2      14336    silu
Qwen/Qwen3-30B-A3B                         Qwen3MoeForCausalLM    48      2048     32/4         MoE    128      8      768      silu
deepseek-ai/DeepSeek-V3                    DeepseekV3ForCausalLM  61      7168     128/128      MoE    256      8      2048     silu
openai/gpt-oss-20b                         GptOssForCausalLM      24      2880     64/8         MoE    32       4      2880     silu
```

표에서 읽을 수 있는 내용은 3가지입니다.

첫째, expert 수 대비 top-k의 비율이 모델마다 크게 다릅니다. Mixtral은 큰 expert 8개 중 2개(25%)를 쓰고, Qwen3-30B-A3B는 작은 expert 128개 중 8개(6.25%), DeepSeek-V3는 256개 중 8개(약 3%)를 씁니다. 이 비율이 낮을수록 total 대비 active parameter가 줄어, 같은 메모리에서 token당 연산량이 작아집니다.

둘째, expert 수를 적는 키 이름이 통일되어 있지 않습니다. Granite, Mixtral, gpt-oss는 `num_local_experts`, Qwen3는 `num_experts`, DeepSeek-V3는 `n_routed_experts`를 씁니다. 스크립트가 [키 후보 3개](../scripts/inspect_config.py#L12)를 차례로 찾는 이유입니다. 새 모델 계열을 조사할 때는 키 이름을 가정하지 말고 1단계처럼 원문을 먼저 읽는 편이 안전합니다.

셋째, MoE 외의 레이어 변형도 같은 표에 나타납니다. `heads(q/kv)` 열에서 대부분의 모델은 kv head가 q head보다 적은 GQA입니다. DeepSeek-V3만 128/128이지만 일반 MHA는 아니며, config 원문에 `kv_lora_rank: 512`가 있는 MLA입니다. 또한 DeepSeek-V3의 `first_k_dense_replace: 3`은 앞쪽 block 3개에는 dense FFN을 쓴다는 뜻이고, `n_shared_experts: 1`은 router와 무관하게 모든 token이 통과하는 shared expert가 1개 있다는 뜻입니다. 이처럼 표에 담지 못한 계열 고유의 키는 원문에서 확인해야 합니다.

## 부록. 실무에서 얻는 것

- 모델 도입을 검토할 때 가중치를 받기 전에 `config.json`부터 읽으면 dense인지 MoE인지, KV cache를 좌우하는 `num_key_value_heads`와 block 수가 얼마인지를 가중치 다운로드 없이 파악할 수 있습니다.
- `intermediate_size`의 의미는 계열마다 다릅니다. Granite MoE와 Mixtral에서는 expert 하나의 내부 차원이지만, Qwen3 MoE는 expert 크기를 `moe_intermediate_size`(768)에 적고 `intermediate_size`(6144)는 expert 계산에 쓰지 않습니다. 키 이름만 보고 FFN 크기를 계산하면 수 배의 오차가 생기므로 3번 시나리오처럼 tensor shape와 대조해야 합니다.
- `num_experts_per_tok`은 학습 시점에 정해진 아키텍처 값입니다. serving에서 속도를 높이려고 이 값을 줄이면 어떤 결과가 생기는지는 [4번 시나리오](4-moe-routing-performance.md#3-top-k-변경에-따른-속도메모리출력-품질-비교)에서 측정합니다.

## 참고 문서

1. [Hugging Face Transformers - Configuration](https://huggingface.co/docs/transformers/main_classes/configuration)
2. [Mixtral of Experts](https://arxiv.org/abs/2401.04088)
3. [DeepSeek-V3 Technical Report](https://arxiv.org/abs/2412.19437)
