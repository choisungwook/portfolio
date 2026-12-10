# 1. 기능 지도: LLM을 구성하는 레이어와 MoE의 위치

"MoE 모델"이라는 표현 때문에 MoE를 Transformer와 대등한 별도 아키텍처로 오해하기 쉽습니다. 그러나 MoE(Mixture of Experts)는 Transformer block 안에 있는 **FFN sublayer 하나를 구현하는 방식**입니다. 이 문서는 LLM을 구성하는 레이어를 token이 지나가는 순서로 정리하고, MoE가 그중 어느 레이어를 대체하는지 설명합니다. 각 레이어를 Hugging Face의 어느 파일에서 확인하는지는 2~4번 시나리오에서 다룹니다.

## 이 핸즈온의 목표

| 기능 | 쓰는 도구 | 입력 | 시나리오 | 달성할 것 |
| --- | --- | --- | --- | --- |
| 레이어 명칭과 위치 파악 | 이 문서 | - | 1 | block, sublayer, module을 구분하고 MoE가 FFN sublayer의 변형임을 설명한다 |
| config로 레이어 구성 확인 | `inspect_config.py` | `config.json` | [2](2-config-inspection.md) | 가중치 없이 dense와 MoE를 판별하고 expert 수와 top-k를 읽는다 |
| 가중치로 레이어 구성 확인 | `inspect_weights.py` | safetensors 헤더 | [3](3-weight-inspection.md) | tensor 이름과 shape로 레이어별 parameter 비중과 active parameter를 계산한다 |
| MoE의 성능 영향 관측 | `moe_runtime.py` | 가중치 전체 | [4](4-moe-routing-performance.md) | router가 고르는 expert를 기록하고 top-k에 따른 속도와 메모리를 측정한다 |

## 계층을 부르는 이름

같은 대상을 문헌, 설정 파일, 코드가 서로 다른 이름으로 부르기 때문에 용어부터 맞춥니다. 특히 "layer"는 문맥에 따라 block 전체를 뜻하기도 하고 그 안의 연산 하나를 뜻하기도 합니다.

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| block (decoder layer) | attention과 FFN을 한 번씩 거치는 반복 단위. 모델은 같은 구조의 block을 N번 쌓는다 | `config.json`의 `num_hidden_layers: 24`, 가중치 이름의 `model.layers.0` ~ `model.layers.23` |
| sublayer | block 안의 연산 단위. Transformer 원 논문이 block을 self-attention sub-layer와 feed-forward sub-layer 2개로 나눠 부른 데서 온 이름 | `self_attn`, `mlp` 또는 `block_sparse_moe` |
| module | PyTorch에서 parameter와 forward 연산을 묶은 객체(`nn.Module`). block도 sublayer도 Linear 하나도 모두 module이다 | `GraniteMoeDecoderLayer`, `GraniteMoeTopKRouter` |
| FFN (MLP) | token마다 독립적으로 적용되는 2~3개의 Linear와 activation. 문헌에 따라 feed-forward network 또는 MLP로 부른다 | `mlp.gate_proj`, `mlp.up_proj`, `mlp.down_proj` |
| dense model | 모든 parameter가 모든 token의 계산에 참여하는 모델 | `granite-3.0-2b-instruct` |
| MoE layer | FFN sublayer를 expert 여러 개와 router로 바꾼 것. token마다 일부 expert만 계산하므로 sparse layer라고도 한다 | `block_sparse_moe` |
| expert | MoE layer 안의 FFN 하나 | `num_local_experts: 32` |
| router (gating network) | token의 hidden state를 보고 사용할 expert를 고르는 Linear | `block_sparse_moe.router.layer.weight [32, 1024]` |
| active parameter | token 하나가 통과하는 parameter 수. dense 모델에서는 total과 같다 | 모델명 `1b-a400m`의 `a400m` |

MoE layer의 명칭은 범주와 구현 방식 2단계로 정리됩니다. 범주로는 Transformer block의 **FFN sublayer**이고, 구현 방식으로는 dense FFN과 대비되는 **sparse MoE layer**입니다. Hugging Face의 Mixtral과 Granite MoE 구현체는 이 자리를 `block_sparse_moe`라는 이름으로 두고, Qwen3 MoE와 DeepSeek-V3는 dense FFN과 같은 `mlp` 아래에 `experts`를 둡니다.

## 레이어 구성 흐름

아래 다이어그램은 decoder-only LLM에서 token ID가 다음 token의 logit이 되기까지 거치는 레이어를 나타냅니다. 점선으로 이어진 상자 2개는 FFN sublayer 자리에 들어갈 수 있는 구현입니다.

```mermaid
flowchart TB
  ids["token IDs"] --> emb["Token Embedding<br/>(vocab × d_model lookup)"]
  emb --> n1
  subgraph blk["Block × N (num_hidden_layers)"]
    direction TB
    n1["Norm (RMSNorm)"] --> attn["Self-Attention sublayer<br/>q, k, v, o projection + RoPE"]
    attn --> r1(("+ residual"))
    r1 --> n2["Norm (RMSNorm)"]
    n2 --> ffn["FFN sublayer"]
    ffn --> r2(("+ residual"))
  end
  r2 --> fn["Final Norm"]
  fn --> head["LM Head<br/>(d_model → vocab logits)"]
  ffn -.-> dense["dense FFN<br/>gate, up, down projection"]
  ffn -.-> moe["MoE layer<br/>router + N experts, top-k만 계산"]
```

## 레이어 카탈로그

decoder-only LLM의 레이어를 token이 지나가는 순서로 정리했습니다. "성능 영향" 열에는 serving 관점에서 그 레이어가 메모리와 연산량 중 어느 쪽을 좌우하는지 적었고, 마지막 2개 열은 2번과 3번 시나리오에서 확인할 위치입니다.

| 레이어 | 하는 일 | 대표 변형 | 성능 영향 | `config.json` 키 | 가중치 이름 |
| --- | --- | --- | --- | --- | --- |
| Token embedding | token ID를 `d_model` 차원 벡터로 바꾸는 lookup table | LM head와 weight tying | `vocab_size × d_model`만큼 메모리를 쓰지만 연산은 행 하나를 읽는 정도다 | `vocab_size`, `hidden_size`, `tie_word_embeddings` | `embed_tokens.weight` |
| Positional encoding | token의 위치 정보를 주입 | learned absolute, sinusoidal, RoPE, ALiBi | RoPE는 parameter가 없고 attention의 q, k에 회전을 적용한다. 지원하는 context 길이를 좌우한다 | `rope_theta`, `max_position_embeddings` | (RoPE는 없음) |
| Normalization | sublayer 입력의 scale을 맞춰 학습을 안정화 | LayerNorm, RMSNorm, pre-norm과 post-norm | parameter와 연산 비중이 0.1% 미만이다 | `rms_norm_eps` | `input_layernorm`, `post_attention_layernorm`, `norm` |
| Self-attention | token이 앞선 token들의 정보를 가져오는 유일한 sublayer | MHA, GQA, MQA, MLA, sliding window | 연산량이 sequence 길이에 따라 늘고, KV cache 크기가 `num_key_value_heads`에 비례한다 | `num_attention_heads`, `num_key_value_heads`, `head_dim` | `self_attn.{q,k,v,o}_proj` |
| FFN (dense) | attention이 모은 정보를 token별로 변환 | GELU MLP, SwiGLU | dense 모델 parameter의 약 3/4를 차지하며 token마다 전부 계산한다 | `intermediate_size`, `hidden_act` | `mlp.{gate,up,down}_proj` |
| FFN (MoE) | 같은 역할을 expert 여러 개가 나눠 맡고 router가 token마다 top-k를 선택 | shared expert 추가, 앞쪽 일부 block만 dense | 메모리는 expert 전체만큼, 연산은 top-k expert만큼 든다 | `num_local_experts`, `num_experts_per_tok` | `block_sparse_moe.*`, `mlp.experts.*`, `mlp.gate` |
| Residual connection | sublayer 입력을 출력에 더해 깊은 stack에서도 gradient가 흐르게 함 | - | parameter가 없다 | - | - |
| LM head | 마지막 hidden state를 vocabulary 크기의 logit으로 변환 | embedding과 weight tying | `vocab_size × d_model`. tying이면 가중치 파일에 따로 저장되지 않는다 | `tie_word_embeddings` | `lm_head.weight` |

attention 변형의 이름은 q head 수와 kv head 수의 관계로 정해집니다. 둘이 같으면 MHA(Multi-Head Attention), kv head가 1개면 MQA(Multi-Query Attention), 그 사이면 GQA(Grouped-Query Attention)입니다. DeepSeek-V3의 MLA(Multi-head Latent Attention)는 k와 v를 낮은 차원으로 압축해 KV cache를 줄이는 방식이며, `config.json`에 `kv_lora_rank` 키가 있는지로 구분합니다.

## decoder-only LLM 밖의 레이어

LLM 주변 모델이나 다른 계열의 모델에서 자주 접하는 레이어는 다음과 같습니다. 이 핸즈온의 실습 대상은 아니지만, Hugging Face에서 config와 tensor 이름으로 확인하는 방법은 같습니다.

| 레이어 | 쓰이는 곳 | 하는 일 |
| --- | --- | --- |
| Cross-attention | encoder-decoder(T5, Whisper), 일부 multimodal 모델 | decoder가 encoder 출력을 참조 |
| Convolution | CNN, Whisper의 오디오 frontend | 인접한 입력을 kernel로 묶어 지역 특징 추출 |
| Patch embedding | ViT 계열 vision encoder | 이미지를 patch로 잘라 token 벡터로 변환 |
| Projector (adapter) | vision-language 모델 | vision encoder 출력을 LLM의 `d_model` 차원으로 변환 |
| Recurrent (RNN, LSTM, GRU) | Transformer 이전의 sequence 모델 | hidden state를 시간 순서로 전달 |
| Pooling | CNN, embedding 모델 | 여러 위치의 값을 하나로 요약 |
| LoRA adapter | fine-tuning | 기존 Linear 옆에 low-rank 행렬 2개를 더해 그 부분만 학습 |
| Classification head | BERT 계열 분류 모델 | hidden state를 class logit으로 변환 |

## 참고 문서

1. [Attention Is All You Need](https://arxiv.org/abs/1706.03762) - block과 sub-layer 용어의 출처
2. [GQA: Training Generalized Multi-Query Transformer Models](https://arxiv.org/abs/2305.13245) - MHA, MQA, GQA의 관계
3. [DeepSeek-V3 Technical Report](https://arxiv.org/abs/2412.19437) - MLA와 shared expert 구성
