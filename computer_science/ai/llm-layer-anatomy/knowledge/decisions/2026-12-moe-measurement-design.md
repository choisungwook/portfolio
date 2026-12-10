---
type: Decision
title: MoE 성능 영향은 같은 모델의 top-k sweep으로 측정
description: dense 모델과 MoE 모델을 비교하지 않고 Granite 1b-a400m의 router top_k만 바꿔 active parameter의 영향을 분리한다.
tags: [llm, moe, huggingface, measurement]
generated: { by: claude-code/unknown, at: 2026-12-10T00:00:00Z }
sources:
  - id: runtime-script
    resource: ../../scripts/moe_runtime.py
    title: 라우팅 관측과 top-k sweep 스크립트
---

# MoE 성능 영향은 같은 모델의 top-k sweep으로 측정

## 결정

- MoE의 속도·메모리 영향은 `ibm-granite/granite-3.0-1b-a400m-instruct` 하나를 CPU에 float32로 올리고, router의 `top_k` 속성만 1~32로 바꿔 측정한다.
- 큰 모델(Mixtral, Qwen3-30B-A3B, DeepSeek-V3, gpt-oss)은 가중치를 받지 않고 `config.json`과 safetensors 헤더만 읽는다.
- active parameter는 config 공식이 아니라 헤더의 tensor shape 집계로 계산한다.

## 이유

- dense 모델과 MoE 모델을 나란히 측정하면 block 수, `d_model`, total parameter가 함께 달라져 속도 차이의 원인을 expert 수로 좁힐 수 없다. `top_k`만 바꾸면 가중치와 메모리가 같고 token당 계산하는 expert 수만 달라진다. `top_k=32`가 dense와 같은 연산 조건이 된다.
- 무작위 초기화한 작은 MoE는 다운로드가 필요 없지만 router의 선택 분포와 생성 텍스트가 의미를 갖지 않는다. 학습된 공개 MoE 중 CPU RAM 8GB 안에서 올라가는 모델이 Granite 1b-a400m(total 1.33B)이었다.
- `intermediate_size`의 의미가 계열마다 달라(Qwen3 MoE는 `moe_intermediate_size`가 expert 크기) config 공식은 모델별로 따로 만들어야 한다. 헤더 집계는 이름 분류 규칙만 맞으면 계열과 무관하게 같은 계산이 된다.
- 헤더 집계는 양자화 checkpoint(gpt-oss의 `U8` block)에서 parameter 수가 절반 수준으로 집계된다. 스크립트에서 보정하지 않고 [troubleshooting](../../docs/troubleshooting.md)에 환산 방법을 남겼다. 계열마다 양자화 저장 형식이 달라 일반화한 보정이 어렵기 때문이다.
