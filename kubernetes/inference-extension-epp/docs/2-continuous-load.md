# 2. 요청이 계속 들어올 때의 비교: 선택 하나가 아니라 선택이 쌓인 결과

요청 1건만 보면 EPP와 Least Request의 차이는 prefill 1초 남짓입니다. 요청이 계속 들어오면 차이의 성격이 바뀝니다. 한 번의 선택이 Pod의 KV cache와 대기열을 바꾸고, 바뀐 상태가 다음 선택의 조건이 되기 때문입니다. 이 문서는 도착 시각과 종류가 같은 요청 흐름을 세 방식에 흘려 결과를 비교합니다.

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 연속 유입 상태에서 라우팅 방식별 TTFT와 prefix cache hit 비교 |
| 사용 도구 | 브라우저의 장면 5와 6, [`scripts/measure.mjs`](../scripts/measure.mjs) |
| 입력 | Poisson 도착. 초당 0.6건, 0.9건, 1.2건, 1.4건 |
| 작업 | 1. 화면에서 방식 전환, 2. 스크립트로 측정, 3. prefix 가중치 변경 |
| 달성할 것 | 부하 구간마다 어느 방식이 무엇을 얻고 무엇을 내주는지 수치로 설명할 수 있는 상태 |

## 시뮬레이션 모델의 가정

수치를 읽기 전에 모델이 무엇을 단순화했는지 알아야 합니다. 아래 값은 [`viz/index.html`의 `CFG`](../viz/index.html)에 있습니다.

| 항목 | 값 | 실제와 다른 점 |
| --- | --- | --- |
| Pod | 4개, KV cache 8,000 토큰 | 요청이 들어올 때 입력과 출력 전체 크기를 미리 예약함. 실제 vLLM은 토큰이 만들어지는 만큼 block을 할당 |
| 요청 | 입력 1,700 토큰(공유 prefix 1,500 + 고유 200). 출력은 80%가 100 토큰, 20%가 1,200 토큰 | 실제 분포는 연속적 |
| prefix 묶음 | 6종. Pod는 최근 2종을 기억 | 실제 prefix cache는 KV cache block 단위로 남고 메모리 압박에 따라 지워짐 |
| 속도 | prefill 초당 1,500 토큰, decode 초당 60 토큰. 동시 실행이 1개 늘 때마다 요청당 속도가 `1/(1+0.25(n-1))`로 감소 | 임의로 정한 값 |
| Least Request | 모든 Pod의 in-flight 개수를 비교해 최소를 선택 | 실제 Envoy는 무작위로 뽑은 2개 중 적은 쪽을 고르므로 이보다 정보가 적음 |
| EPP | metric과 cache 위치를 지연 없이 정확히 앎 | 실제 EPP는 metric을 기본 50ms 주기로 수집하고, prefix 위치는 자신이 보낸 기록으로 추정 |

Least Request에는 실제보다 유리한 조건을, EPP에도 실제보다 유리한 조건을 줬습니다. 절대 수치는 이 모델 안에서만 의미가 있고, 볼 것은 방식 사이의 방향과 부하에 따른 변화입니다.

## 실습

시작 위치는 `kubernetes/inference-extension-epp`입니다.

### 1. 화면에서 방식을 바꿔 가며 TTFT와 cache hit 관찰

장면 5에서 아래쪽 **Round Robin**, **Least Request**, **EPP** 버튼을 30초쯤 간격으로 바꿉니다. 방식을 바꿔도 Pod에 쌓인 요청은 그대로 남고 고르는 방식만 달라집니다. 오른쪽 위 수치는 방식을 바꾼 시점부터 다시 집계합니다.

EPP로 바꾸면 같은 색 띠가 같은 Pod에 모이기 시작하고 `prefix cache hit`가 80% 안팎으로 올라갑니다. Round Robin으로 되돌리면 색이 다시 섞이고 30%대로 내려갑니다.

### 2. 같은 요청 흐름을 세 방식에 흘려 측정

화면의 수치는 최근 요청만 반영하므로 방식끼리 비교하기에는 흔들립니다. 스크립트는 seed를 고정해 같은 요청 흐름 900초 분량을 방식마다 따로 흘리고, 앞 120초에 도착한 요청을 빼고 집계합니다. 장면 6의 표도 같은 계산입니다.

```bash
node scripts/measure.mjs
```

```text
rate  policy         requests  ttft_p50  ttft_p95  cache_hit  max_waiting  waiting_at_end
0.6   Round Robin         493      1.14      7.80        32%            6               0
0.6   Least Request       493      1.13      1.45        34%            3               0
0.6   EPP                 494      0.16      1.40        93%            5               0
0.9   Round Robin         710      1.45     22.97        33%           17               0
0.9   Least Request       711      1.41      7.83        32%           12               0
0.9   EPP                 711      0.18      8.84        84%            9               0
1.2   Round Robin         852     26.08    106.95        34%           79              78
1.2   Least Request       907     20.72     50.18        33%           48              24
1.2   EPP                 922      7.05     34.96        69%           34               9
1.4   Round Robin         874     86.03    194.44        34%          201             200
1.4   Least Request       894     84.84    139.52        37%          189             175
1.4   EPP                 993     49.73    117.15        92%          109              81
```

`requests`는 첫 토큰을 받은 요청 수, `ttft_p50`과 `ttft_p95`는 초 단위 TTFT, `max_waiting`은 네 Pod의 대기열 합계가 가장 컸던 순간의 값, `waiting_at_end`는 900초 시점에 아직 기다리는 요청 수입니다. 부하 구간별로 읽으면 세 가지가 보입니다.

여유가 있는 구간(초당 0.6건)에서는 대기가 거의 없어 TTFT가 prefill 시간으로 정해집니다. EPP의 p50은 0.16초이고 나머지 둘은 1.1초입니다. cache hit 93%가 만든 차이입니다. Round Robin의 p95가 7.80초로 튀는 것은 긴 요청이 겹친 Pod에 순서대로 요청을 계속 보냈기 때문입니다.

처리 용량에 가까운 구간(초당 0.9건)에서는 EPP의 p50이 여전히 0.18초인데 p95는 8.84초로 Least Request의 7.83초보다 깁니다. prefix 가중치 3이 대기열 가중치 2보다 커서, cache를 가진 Pod에 대기열이 생겨도 포화 기준에 닿기 전까지는 그 Pod를 다시 고르기 때문입니다. EPP는 중앙값을 얻고 꼬리 지연을 일부 내줬습니다.

처리 용량을 넘는 구간(초당 1.2건 이상)에서는 세 방식 모두 대기열이 줄지 않습니다. 그래도 EPP가 처리한 요청 수가 가장 많습니다. 초당 1.4건에서 Round Robin은 874건, EPP는 993건입니다. prefill을 건너뛴 만큼 KV cache를 점유하는 시간이 줄어 같은 GPU로 더 많은 요청을 끝냈습니다. 이 구간의 TTFT는 아직 첫 토큰을 받지 못한 요청이 빠져 있어 실제보다 낮게 나오므로 `waiting_at_end`를 함께 봅니다.

![장면 6: 초당 0.9건에서 세 방식을 비교한 표가 왼쪽 패널에 표시됨](../imgs/viz-compare.png)

### 3. prefix 가중치를 낮춰 꼬리 지연 변화 확인

2단계에서 본 꼬리 지연이 prefix 가중치 때문인지 확인합니다. `--prefix`는 EPP의 prefix 가중치를 바꾸고 대기열과 KV cache 가중치는 2로 둡니다.

```bash
node scripts/measure.mjs --prefix=1 0.9
node scripts/measure.mjs --prefix=0 0.9
```

초당 0.9건의 EPP 행만 모으면 다음과 같습니다.

| prefix 가중치 | TTFT p50 | TTFT p95 | cache hit |
| --- | --- | --- | --- |
| 3 (기본) | 0.18초 | 8.84초 | 84% |
| 1 | 0.18초 | 5.87초 | 75% |
| 0 | 1.41초 | 8.07초 | 34% |

가중치를 1로 낮추면 cache hit가 9%p 줄지만 p95는 5.87초로 내려가 Least Request의 7.83초보다 짧아집니다. 0으로 두면 EPP는 부하만 보는 로드밸런서가 되고 수치도 Least Request와 비슷해집니다. 이 모델에서 EPP가 Least Request를 앞서는 이유의 대부분은 prefix cache입니다. 부하를 초당 1.2건으로 올리면 순서가 뒤집혀 가중치 3이 p50 7.05초, 가중치 1이 15.79초입니다. 용량이 모자랄 때는 prefill을 아끼는 쪽이 대기열을 더 빨리 줄입니다.

## 부록. 실무에서 얻는 것

EPP의 가중치는 정답이 있는 값이 아니고 워크로드의 prefix 공유 정도와 운영 부하 구간에 따라 달라지는 값입니다. prefix가 길고 반복이 많으면 prefix 쪽에 무게를 두는 편이 유리하고, prefix 공유가 적으면 대기열과 KV cache 쪽이 유리합니다. llm-d가 제공하는 구성도 하나가 아닙니다. Router chart의 기본값은 세 scorer의 가중합이고, optimized-baseline 가이드는 prefix cache를 filter로 먼저 적용한 뒤 토큰 부하로 점수를 냅니다[^optimized].

처리 용량을 넘는 부하에서는 어떤 라우팅도 대기열을 없애지 못합니다. 라우팅은 같은 GPU에서 낭비를 줄일 뿐이고, 용량 부족은 replica 증설이나 요청 거절로 풀어야 합니다. EPP가 우선순위가 낮은 요청을 거절하는 기능은 [3. Gateway API에서 EPP 연결](./3-gateway-api.md)에서 다룹니다.

실제 측정 사례는 llm-d 블로그에 있습니다[^kvcache-blog]. 이 문서의 수치와 조건이 다르므로 직접 비교하지 않습니다.

## 참고 문서

1. [llm-d optimized-baseline 가이드의 Router values](https://github.com/llm-d/llm-d/blob/main/guides/optimized-baseline/router/optimized-baseline.values.yaml)
2. [KV-Cache Wins You Can See (llm-d 블로그)](https://llm-d.ai/blog/kvcache-wins-you-can-see)

[^optimized]: 참고 문서 1.
[^kvcache-blog]: 참고 문서 2.
