# 4. MoE layer의 라우팅 관측과 성능 영향 측정

## 이 시나리오의 목표

| 기능 | 쓰는 도구 | 입력 | 작업 | 달성할 것 |
| --- | --- | --- | --- | --- |
| MoE layer의 동작과 성능 영향 확인 | [moe_runtime.py](../scripts/moe_runtime.py), `transformers`, PyTorch(CPU) | `granite-3.0-1b-a400m-instruct` 가중치 | 1~3 | router가 token마다 고르는 expert를 기록하고, top-k를 바꿨을 때 속도, 메모리, 출력이 어떻게 달라지는지 측정한다 |

## MoE layer가 하는 일

dense FFN은 block에 들어온 모든 token을 같은 가중치로 변환합니다. MoE layer는 같은 자리에 FFN을 N개 두고, 각 FFN을 expert라고 부릅니다. token의 hidden state `x`가 들어오면 router라는 Linear 하나가 expert N개에 대한 점수를 계산하고, 점수가 높은 k개만 골라 그 expert들의 출력을 가중합합니다.

```text
점수      g = W_router · x                      (expert N개에 대한 logit)
선택      S = top-k(g)                          (점수가 높은 expert k개)
가중치    w = softmax(g[S])                     (선택된 k개 안에서 정규화)
출력      y = Σ_{i ∈ S} w_i · Expert_i(x)
```

선택되지 않은 expert는 그 token에 대해 계산되지 않습니다. 따라서 N개의 가중치가 모두 메모리에 있어야 하지만 token 하나에 드는 연산은 k개분입니다. MoE의 성능 특성은 이 비대칭에서 비롯합니다.

MoE를 이해할 때 자주 생기는 오해를 구분해 둡니다.

| 구분 | MoE layer의 동작 | 흔한 오해 |
| --- | --- | --- |
| 라우팅 단위 | token마다, block마다 따로 expert를 고른다 | 요청이나 prompt 단위로 모델 하나를 고른다 |
| 적용 범위 | FFN sublayer만 expert로 나눈다 | attention, embedding까지 expert별로 나뉜다 |
| expert의 성격 | 학습 과정에서 역할이 자동으로 나뉜 FFN | "코드 전문가", "수학 전문가"처럼 사람이 지정한 도메인 모델이다 |
| 메모리 | expert 전부를 올려야 한다 | active parameter만큼만 메모리를 쓴다 |

요청 단위로 여러 모델 중 하나를 고르는 구조는 model routing이나 ensemble이며, 모델 내부의 레이어인 MoE와는 적용 단위가 다릅니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| router | hidden state를 expert별 점수로 바꾸는 Linear | `GraniteMoeTopKRouter`, 가중치 shape `[32, 1024]` |
| top-k | token마다 선택하는 expert 수 | `num_experts_per_tok: 8` |
| load balancing | 특정 expert에 token이 몰리지 않도록 사용량을 고르게 분산하는 기법. 학습 시 보조 loss로 유도한다 | config의 `router_aux_loss_coef` |
| forward hook | module의 입출력을 실행 중에 가로채는 PyTorch 기능 | router 출력에서 선택된 expert index 수집 |
| RSS | 프로세스가 점유한 물리 메모리 | 5.39GiB |

## MoE가 필요한 이유

dense 모델은 parameter를 늘려 품질을 높일 수 있지만, 모든 parameter가 모든 token의 계산에 참여하므로 token당 연산량도 같은 비율로 늘어납니다. [3번 시나리오](3-weight-inspection.md#3-dense-모델의-parameter-분포-비교)에서 dense 모델 parameter의 76.4%가 FFN에 있었으므로, FFN을 sparse하게 계산하면 모델의 용량(total parameter)과 token당 연산량(active parameter)을 분리할 수 있습니다. Mixtral 논문은 token당 13B만 계산하는 Mixtral 8x7B가 대부분의 benchmark에서 Llama 2 70B와 같거나 더 높은 성능을 냈다고 보고했습니다.

추론 비용을 줄이는 다른 방법과 비교하면 MoE가 줄이는 대상이 구분됩니다.

| 방법 | 메모리 | token당 연산량 | 조건 |
| --- | --- | --- | --- |
| 더 작은 dense 모델 사용 | 감소 | 감소 | 품질 저하를 수용해야 한다 |
| 양자화 | 감소 | 하드웨어 지원에 따라 감소 | 정밀도 손실이 있다 |
| MoE | total 기준으로 유지 | active 기준으로 감소 | 학습 단계에서 아키텍처로 정해야 한다 |
| distillation | 감소 | 감소 | teacher 모델과 재학습이 필요하다 |

MoE는 메모리를 줄이지 않습니다. 메모리는 충분하지만 token당 연산량이 병목인 환경에서 유리하고, 메모리가 병목인 환경에서는 같은 메모리에 들어가는 dense 모델보다 유리하다고 단정할 수 없습니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| `ibm-granite/granite-3.0-1b-a400m-instruct` | 실습 대상 MoE 모델. total 1.33B, active 0.43B, block 24개, expert 32개, top-k 8 |
| `GraniteMoeTopKRouter` | block마다 있는 router. `top_k` 속성을 가진다 |
| forward hook | router가 반환하는 선택 결과를 수집 |
| `model.generate` | top-k별 생성 속도 측정 |
| `psutil` | 프로세스 RSS 측정 |

## 흐름

token 하나가 MoE layer를 통과하는 과정입니다. 실선은 계산되는 경로, 점선은 선택되지 않아 계산이 생략되는 expert입니다.

```mermaid
flowchart LR
  x["hidden state x<br/>(token 1개)"] --> router["router<br/>Linear 1024 → 32"]
  router --> topk["top-k 선택 (k=8)<br/>softmax로 가중치 계산"]
  topk --> e1["expert 3"]
  topk --> e2["expert 17"]
  topk --> e3["… 총 8개"]
  topk -.-> skip["나머지 expert 24개<br/>계산하지 않음"]
  e1 --> sum(("가중합"))
  e2 --> sum
  e3 --> sum
  sum --> y["출력 y"]
```

## 실습

환경 준비는 [setup.md](setup.md)를 따르고, 명령은 `computer_science/ai/llm-layer-anatomy`에서 실행합니다. 아래 수치는 4 vCPU, RAM 15GB인 Linux 환경에서 GPU 없이 PyTorch 2.15.0(CPU), transformers 5.27.0으로 측정했습니다. 생성 속도는 CPU 사양에 따라 달라집니다. top-k에 따른 증감 방향은 다른 환경에서 확인하지 않았습니다.

### 1. 모델 로드와 측정 스크립트 실행

스크립트 하나가 라우팅 관측과 top-k sweep을 차례로 수행합니다. 첫 실행에서는 가중치 2.7GB를 내려받고, 측정 자체는 약 40초가 걸립니다.

```bash
uv run scripts/moe_runtime.py
```

스크립트의 동작 중 결과 해석에 필요한 부분은 3가지입니다. 첫째, [모델을 float32로 올립니다](../scripts/moe_runtime.py#L94-L100). checkpoint는 bfloat16이지만 CPU에서는 float32 연산이 빠르기 때문이며, 그 결과 메모리는 parameter당 4 byte를 씁니다. 둘째, [record_routing()](../scripts/moe_runtime.py#L38-L48)이 block 24개의 router에 forward hook을 걸어 router가 반환하는 `(logit, 가중치, 선택된 expert index)` 중 index를 수집합니다. 셋째, [set_top_k()](../scripts/moe_runtime.py#L64-L67)가 router의 `top_k` 속성만 바꿉니다. 가중치는 그대로 두고 token마다 계산하는 expert 수만 바꾸므로, 같은 모델에서 active parameter만 달라지는 조건을 만들 수 있습니다.

### 2. router가 선택한 expert 분포 확인

출력의 앞부분은 성격이 다른 prompt 2개(Python 코드, 영어 산문)를 각각 한 번 forward하면서 block 0, 12, 23의 router가 선택한 expert를 집계한 결과입니다. 괄호 안의 값은 그 block에서 일어난 전체 선택(token 수 × 8) 중 해당 expert가 차지한 비율입니다.

```text
== router가 고른 expert (layer별 상위 5개, 괄호는 전체 선택 중 비율) ==
[code] tokens=27, top_k=8
  layer  0: used 30/32 experts | e31(7%), e9(6%), e13(6%), e17(5%), e3(5%)
  layer 12: used 31/32 experts | e13(8%), e7(7%), e19(6%), e6(6%), e8(6%)
  layer 23: used 28/32 experts | e27(9%), e20(8%), e16(8%), e9(7%), e30(6%)
[prose] tokens=18, top_k=8
  layer  0: used 31/32 experts | e25(8%), e31(7%), e6(5%), e3(5%), e22(5%)
  layer 12: used 30/32 experts | e26(10%), e16(9%), e6(6%), e1(6%), e29(6%)
  layer 23: used 32/32 experts | e30(11%), e16(10%), e10(10%), e2(8%), e21(6%)
```

`top_k=8`은 2번 시나리오에서 읽은 `num_experts_per_tok`와 같고, token마다 expert 8개가 선택되었다는 뜻입니다. 이 출력에서 확인할 점은 2가지입니다.

첫째, 사용량이 여러 expert에 고르게 분산되어 있습니다. token이 18~27개뿐인 짧은 입력인데도 block마다 expert 32개 중 28~32개가 한 번 이상 선택되었습니다. 완전히 균등하다면 expert 하나의 비율은 1/32인 약 3.1%인데, 가장 많이 선택된 expert도 7~11%에 그칩니다. 소수의 expert에 token이 몰리면 나머지 expert의 parameter는 메모리만 차지하므로, MoE 학습에서는 load balancing을 유도합니다. 이번 출력은 그 효과가 추론 시점에도 유지됨을 나타냅니다.

둘째, 같은 block이라도 입력에 따라 많이 선택되는 expert가 달라집니다. block 12에서 코드 입력은 e13, e7, e19 순이고 산문 입력은 e26, e16, e6 순입니다. 다만 이 결과만으로 "e13은 코드 담당 expert"라고 해석하기는 어렵습니다. 입력이 각 1건이고 token 수가 적으며, 입력 2건 모두 거의 모든 expert를 사용했기 때문입니다. Mixtral 논문의 routing 분석도 expert가 주제별로 뚜렷하게 나뉘지 않고 구문이나 token 위치에 더 가깝게 반응한다고 보고했습니다. expert의 역할 분담은 router가 학습 과정에서 스스로 형성한 것이라 사람이 붙인 도메인 이름과 일대일로 대응하지 않습니다.

### 3. top-k 변경에 따른 속도·메모리·출력 품질 비교

출력의 뒷부분은 같은 질문("Explain what a load balancer does.")에 대해 router의 `top_k`를 1부터 32까지 바꿔 가며 48 token을 greedy decoding으로 생성한 결과입니다. `do_sample=False`로 sampling의 무작위성을 제거했고, `min_new_tokens`와 `max_new_tokens`를 같게 두어 생성 길이를 고정했습니다. `top_k=8`이 학습된 값이고, `top_k=32`는 모든 expert를 계산하므로 연산량 면에서 같은 크기의 dense 모델과 같은 조건입니다.

```text
== top_k sweep (greedy, 48 new tokens, threads=4) ==
top_k   tok/s  RSS(GiB)  text
    1   29.14      5.39  ' foragger wisesibling Forknin- These mean some cor- –\n     ores De3ano'
    2   22.26      5.39  "\namonz(the character for some Ego/Dashridge's range 4%] if V.scober**)"
    4   19.07      5.39  '1. A load balancer is a cruccomon (unaufraid) that distributes network'
    8   13.15      5.39  'A load balancer is a device or software that distributes network or ap'
   16    8.93      5.39  'A load balancer is a device or software that distributes network or ap'
   32    5.73      5.39  'A load balancer is a device or software that distributes the traffic o'
```

`tok/s` 값은 실행마다 수 % 범위에서 달라집니다. 열마다 확인할 내용은 다음과 같습니다.

**메모리는 top-k와 무관합니다.** RSS는 모든 행에서 5.39GiB입니다. total parameter 1.33B에 float32의 4 byte를 곱한 약 4.97GiB에 런타임이 쓰는 메모리가 더해진 값이며, expert를 1개만 계산하든 32개 모두 계산하든 가중치 전체가 메모리에 올라가 있습니다. active parameter가 0.43B라는 사실은 메모리 사용량에 반영되지 않습니다.

**속도는 계산하는 expert 수에 따라 달라집니다.** 학습된 설정인 `top_k=8`은 13.15 tok/s이고, 모든 expert를 계산하는 `top_k=32`는 5.73 tok/s입니다. 같은 가중치, 같은 메모리에서 expert의 1/4만 계산함으로써 생성 속도가 약 2.3배가 되었고, MoE가 dense 대비 얻는 이득이 이 차이입니다. 다만 active parameter는 3.1배(1,334M 대 429M) 차이인데 속도는 2.3배 차이에 그칩니다. token당 소요 시간으로 환산하면 `top_k=1`일 때도 약 34ms가 드는데, attention, norm, router처럼 top-k와 무관한 고정 연산과 expert별로 token을 모아 계산하는 과정의 overhead가 있기 때문입니다. active parameter 비율은 속도 향상의 상한이며, 구현과 하드웨어에 따라 그보다 낮은 값이 측정됩니다.

**이 모델에서 top-k를 serving 시점에 바꾸면 품질이나 속도 중 하나를 잃습니다.** `top_k`를 4 이하로 줄이면 속도는 빨라지지만 출력 품질이 크게 떨어집니다. `top_k=4`에서는 문장 구조는 남아 있으나 없는 단어가 섞이고, 2 이하에서는 의미 없는 문자열이 생성됩니다. router와 expert가 "8개의 출력을 가중합한다"는 전제로 함께 학습되었으므로, 일부만 더하면 다음 block이 학습 때 본 적 없는 분포의 입력을 받기 때문입니다. 반대로 16이나 32로 늘리면 문장은 유지되고 속도만 느려집니다. 추가된 expert는 router 점수가 낮아 가중치가 작으므로 출력에 기여하는 정도가 작습니다. 이 결과에서 `num_experts_per_tok`은 batch size 같은 운영 parameter가 아니라 `num_hidden_layers`와 같은 아키텍처 값에 가깝다는 점을 확인할 수 있습니다.

## 부록. 실무에서 얻는 것

- **용량 산정은 total과 active를 따로 계산합니다.** GPU 메모리에 올라가는지는 total parameter(와 KV cache)로 판단하고, token당 지연은 active parameter로 추정합니다. "30B-A3B"를 3B 모델의 메모리로 운영할 수 있다고 판단하면 가중치 로드 단계에서 메모리 부족으로 실패합니다.
- **속도 이득은 active 비율보다 작습니다.** 이번 측정에서는 3.1배의 parameter 차이가 2.3배의 속도 차이로 나타났습니다. GPU에서 여러 요청을 batch로 처리하면 token마다 다른 expert로 분산되어 expert별 행렬 연산의 크기가 작아지므로, dense 모델만큼 batch 효율이 나오지 않을 수 있습니다. 도입 전에 대상 serving engine에서 직접 측정해야 합니다.
- **이 측정의 한계**는 CPU, 단일 요청, 1.3B 모델이라는 조건입니다. GPU에서 batch를 키웠을 때의 처리량, expert를 여러 GPU에 나누는 배치, 양자화와의 조합은 이 실습의 범위 밖이며 결과가 달라질 수 있습니다.
- **MoE 여부는 모델 선택의 한 기준일 뿐입니다.** 같은 메모리 예산에서 dense 모델과 MoE 모델 중 어느 쪽이 나은지는 workload의 병목이 메모리인지 연산량인지, 그리고 대상 작업에서의 품질 평가 결과에 따라 달라집니다.

## 참고 문서

1. [Outrageously Large Neural Networks: The Sparsely-Gated Mixture-of-Experts Layer](https://arxiv.org/abs/1701.06538) - top-k gating MoE layer의 출처
2. [Switch Transformers](https://arxiv.org/abs/2101.03961) - Transformer의 FFN을 MoE로 대체하고 load balancing loss를 정리
3. [Mixtral of Experts](https://arxiv.org/abs/2401.04088) - Llama 2 70B와의 성능 비교, routing 분석
4. [IBM Granite 3.0 1B-A400M Instruct model card](https://huggingface.co/ibm-granite/granite-3.0-1b-a400m-instruct)
