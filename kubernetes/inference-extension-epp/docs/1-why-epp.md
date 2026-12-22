# 1. EPP가 필요한 이유: 리버스 프록시는 Pod 안을 보지 못한다

리버스 프록시의 로드밸런싱은 "요청은 서로 비슷하고, 어느 서버가 받아도 결과가 같다"는 가정 위에서 동작합니다. LLM 요청은 이 가정을 둘 다 깹니다. EPP(Endpoint Picker)는 프록시가 요청을 보낼 Pod를 고르기 직전에 모델 서버의 내부 상태를 근거로 Pod를 정해 주는 별도 프로세스입니다.

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 모델 서버의 상태를 근거로 요청마다 Pod를 선택 |
| 사용 도구 | 브라우저, [`viz/index.html`](../viz/index.html) |
| 입력 | 짧은 요청(출력 100 토큰)과 긴 요청(출력 1,200 토큰) |
| 작업 | 1. 요청 크기 확인, 2. Round Robin, 3. Least Request, 4. EPP 점수표 |
| 달성할 것 | "프록시가 가진 정보로는 왜 부족하고, EPP는 무엇을 더 보는가"를 설명할 수 있는 상태 |

## 웹 요청의 가정과 LLM 요청의 실제

Envoy나 NGINX가 다루던 웹 요청은 수 ms에서 수십 ms에 끝나고 크기가 고르게 분포합니다. 서버는 상태를 DB에 두므로 어느 replica가 받아도 비용이 같습니다. 이 조건에서는 요청 개수를 고르게 나누면 일도 고르게 나뉩니다. Round Robin이 잘 동작하는 이유입니다.

LLM 요청은 세 가지가 다릅니다.

첫째, 요청마다 일의 크기가 수십 배 다릅니다. 모델은 출력 토큰을 하나씩 만들기 때문에 100 토큰짜리 답과 1,200 토큰짜리 답은 GPU를 붙잡는 시간이 12배 차이 납니다. 프록시는 요청이 끝나기 전까지 출력 길이를 알 수 없습니다.

둘째, 요청은 처리되는 동안 GPU 메모리를 계속 차지합니다. 모델 서버는 이미 계산한 토큰의 attention 중간값을 KV cache에 보관하고, 입력과 출력이 길수록 KV cache를 많이 씁니다. vLLM은 KV cache에 자리가 있는 만큼만 요청을 동시에 실행하고, 자리가 없으면 서버 안의 대기열에 세웁니다. 이 대기열은 프록시 밖에 있어 프록시가 볼 수 없습니다.

셋째, 어느 Pod가 받느냐에 따라 비용이 달라집니다. 같은 system prompt나 같은 대화 이력으로 시작하는 요청이 직전에 처리된 Pod로 가면, 그 Pod는 KV cache에 남은 prefix 계산 결과를 다시 써서 prefill을 건너뜁니다. 다른 Pod로 가면 prefix 전체를 처음부터 계산합니다. Pod는 stateless가 아닙니다.

Kubernetes 블로그는 Inference Extension을 소개하며 같은 이유를 들었습니다. LLM 추론은 오래 실행되고, 자원을 많이 쓰고, 부분적으로 stateful이라 HTTP 경로나 Round Robin에 맞춘 로드밸런서로는 부족하다는 설명입니다[^k8s-blog].

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| EPP | Endpoint Picker. 프록시의 질의를 받아 요청을 보낼 Pod를 정해 주는 프로세스 | 화면 위쪽의 초록색 상자 |
| TTFT | Time To First Token. 요청 도착부터 첫 출력 토큰까지의 시간. 대기열에서 기다린 시간과 prefill 시간의 합 | 화면 오른쪽 위 `TTFT p50`, `TTFT p95` |
| prefill | 입력 토큰 전체를 한 번에 계산해 KV cache를 채우는 단계 | 입력 1,700 토큰, 초당 1,500 토큰 |
| decode | 출력 토큰을 하나씩 만드는 단계 | 초당 60 토큰 |
| KV cache | 계산이 끝난 토큰의 key와 value 텐서를 보관하는 GPU 메모리 | Pod당 8,000 토큰. Pod 안의 색 띠 |
| prefix cache | 이전 요청이 남긴 KV cache 중 다음 요청의 앞부분과 겹치는 구간 | Pod 위의 색 타일. Pod당 2개 |
| in-flight 요청 | 프록시가 보냈고 아직 응답이 끝나지 않은 요청 | Least Request의 "처리 중인 요청 수" |

## 프록시의 선택지가 놓치는 정보

Envoy가 제공하는 로드밸런싱 방식과 각 방식이 판단에 쓰는 정보를 나란히 놓으면 빈자리가 드러납니다[^envoy-lb].

| 방식 | 판단에 쓰는 정보 | LLM 요청에서 놓치는 것 |
| --- | --- | --- |
| Round Robin | 순서 | 요청 크기, Pod의 대기열, cache 위치 전부 |
| Least Request | 그 Envoy가 보낸 in-flight 요청 개수 | 요청 크기와 cache 위치. 긴 요청 1개와 짧은 요청 1개가 같은 1 |
| Ring Hash, Maglev | 헤더나 cookie의 hash | Pod의 부하. 같은 key는 Pod가 포화해도 같은 Pod로 감 |
| EPP | 모델 서버가 보고한 대기열 길이와 KV cache 사용률, 요청 본문의 prefix | 출력 길이는 EPP도 미리 알지 못함 |

Least Request는 요청 개수를 세므로 Round Robin보다 실제 부하에 가깝습니다. 다만 개수는 일의 양이 아닙니다. Ring Hash는 같은 세션을 같은 Pod로 보내 cache를 살리지만 부하를 보지 않습니다. 부하와 cache를 함께 보려면 프록시 밖의 정보, 곧 모델 서버가 내는 metric과 요청 본문이 필요합니다. 이 일을 프록시에 넣지 않고 별도 프로세스로 뺀 것이 EPP입니다.

EPP도 모든 것을 알지는 못합니다. 출력 길이는 요청이 끝나야 정해지므로, EPP는 지금 각 Pod의 KV cache가 얼마나 찼는지를 보고 "이미 큰 일을 쥔 Pod"를 피합니다.

## EPP가 Pod를 고르는 순서

EPP는 요청 하나마다 filter, scorer, picker를 차례로 실행합니다[^router-arch].

1. filter는 후보에서 뺄 Pod를 정합니다. 기본 구성은 대기열이 5개 이상이거나 KV cache 사용률이 80% 이상인 Pod를 포화로 보고 뺍니다.
2. scorer는 남은 Pod마다 0에서 1 사이의 점수를 냅니다. 대기열이 짧을수록, KV cache가 비어 있을수록, 요청의 prefix가 그 Pod에 있을 가능성이 높을수록 점수가 높습니다.
3. picker는 가중치를 곱해 더한 합계가 가장 높은 Pod를 고릅니다.

llm-d Router의 Helm chart 기본값은 대기열 2, KV cache 2, prefix 3입니다. 시뮬레이션도 이 가중치와 포화 기준을 그대로 썼습니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| Gateway (Envoy) | 클라이언트 연결을 받고, EPP가 정해 준 Pod로 요청을 전달 |
| EPP | 모델 서버의 metric을 주기적으로 수집하고, 요청마다 Pod를 선택 |
| 모델 서버 Pod | 요청을 KV cache 용량만큼 동시에 실행하고, 대기열 길이와 KV cache 사용률을 metric으로 노출 |

## 흐름

요청 하나가 Gateway에 도착해 Pod에 전달되기까지의 순서입니다.

```mermaid
sequenceDiagram
    participant C as 클라이언트
    participant G as Gateway (Envoy)
    participant E as EPP
    participant P as 모델 서버 Pod
    P-->>E: metric 수집 (대기열, KV cache 사용률)
    C->>G: POST /v1/chat/completions
    G->>E: 어느 Pod로 보낼지 질의 (헤더와 본문 전달)
    E->>E: filter, scorer, picker
    E-->>G: 선택한 Pod의 주소
    G->>P: 요청 전달
    P-->>C: 토큰 스트리밍
```

## 실습

시뮬레이션은 장면 6개로 구성됩니다. 이 문서는 요청을 1건씩 보내는 장면 1에서 4까지를 다루고, 요청이 계속 들어오는 장면 5와 6은 [2. 요청이 계속 들어올 때의 비교](./2-continuous-load.md)에서 다룹니다. 여는 방법은 [실습 환경 준비](./setup.md)에 있습니다.

화면의 시간은 실제보다 2배 빠르게 흐릅니다. 아래 시간은 모두 시뮬레이션 시간입니다.

### 1. 짧은 요청과 긴 요청이 차지하는 KV cache 비교

장면 1에서 **＋ 긴 요청**을 한 번 누르고, 공이 Pod에 들어가면 **＋ 짧은 요청**을 누릅니다. 장면 1은 Round Robin이라 두 요청은 Pod 1과 Pod 2로 갑니다.

- 긴 요청이 들어간 Pod의 라벨은 `KV 36%`가 됩니다. 입력 1,700 토큰과 출력 1,200 토큰을 합친 2,900 토큰이 8,000 토큰 중 차지하는 비율입니다.
- 짧은 요청이 들어간 Pod의 라벨은 `KV 23%`입니다. 1,800 토큰입니다.
- 짧은 요청의 띠는 약 3초 뒤에 사라지고, 긴 요청의 띠는 약 21초 동안 남습니다.

프록시가 보기에 두 요청은 똑같이 1건입니다. Pod가 보기에는 메모리를 1.6배, 시간을 7배 쓰는 다른 일입니다.

### 2. Round Robin에서 대기열이 한쪽에 쌓이는 상황 확인

**다음 ▶**을 눌러 장면 2로 가면 요청이 초당 0.9건으로 계속 들어옵니다. Pod 위의 `대기` 숫자를 지켜봅니다.

![Round Robin 장면: Pod 3과 Pod 4에는 대기열이 4개, 5개 쌓였고 Pod 1은 대기 없이 KV 59%](../imgs/viz-round-robin.png)

위 화면은 부하를 초당 1.1건으로 올린 상태입니다. Pod 3과 Pod 4에는 요청이 4개, 5개 기다리는데 Pod 1은 대기가 없고 KV cache도 41%가 비어 있습니다. Round Robin은 다음 요청을 순서에 따라 다시 Pod 4로 보냅니다. Pod 위에는 `cache miss`가 반복해서 뜹니다. 같은 색 요청이 네 Pod에 흩어지기 때문입니다.

### 3. Least Request가 구분하지 못하는 두 Pod 확인

장면 3으로 가서 오른쪽 표의 `처리 중인 요청 수`가 같은 두 Pod를 찾고, 두 Pod의 `KV` 값을 비교합니다. 개수가 2로 같아도 긴 요청 2개를 쥔 Pod는 KV 73%이고 짧은 요청 2개를 쥔 Pod는 KV 45%입니다. Least Request는 두 Pod를 동점으로 보고 무작위로 고릅니다. cache hit 비율은 Round Robin과 비슷한 30%대에 머뭅니다. 개수 정보에는 cache 위치가 들어 있지 않기 때문입니다.

### 4. EPP 점수표에서 선택을 가른 항목 확인

장면 4는 요청이 40초 동안 들어온 뒤 유입을 멈춘 상태로 시작합니다. 곧바로 **＋ 짧은 요청**을 누르면 오른쪽에 점수표가 나옵니다.

![EPP 장면: Pod 1은 포화로 제외되고 Pod 2가 prefix 점수 덕분에 합계 6.28로 선택됨](../imgs/viz-epp-score.png)

```text
Pod     대기열 ×2   KV 여유 ×2   prefix ×3   합계
Pod 1   포화 · 후보에서 제외
Pod 2   1.00        0.64         1           6.28   ◀
Pod 3   1.00        0.28         0           2.55
Pod 4   1.00        0.41         0           2.83
```

표는 EPP가 선택한 순간의 값입니다. Pod 1은 KV cache 사용률이 80%를 넘어 filter에서 빠졌습니다. 남은 세 Pod는 대기열 점수가 같고, 분홍색 prefix의 cache를 가진 Pod는 Pod 2뿐이라 prefix 점수 3점이 선택을 갈랐습니다. 요청이 Pod 2에 들어가면 `cache hit · prefill 생략`이 뜨고 TTFT는 약 0.15초입니다. cache가 없는 Pod로 갔다면 prefill 1,700 토큰을 모두 계산해 약 1.1초가 걸립니다.

누르는 시점과 요청의 색에 따라 표의 값은 달라집니다. 몇 건을 더 보내면 prefix 점수가 0인 Pod끼리 KV 여유로 승부가 나는 경우와, cache를 가진 Pod가 포화로 빠져 다른 Pod가 선택되는 경우를 볼 수 있습니다.

## 부록. 실무에서 얻는 것

EPP를 넣을지 판단할 때 볼 것은 워크로드가 위의 세 가지 차이를 실제로 갖고 있는가입니다. 출력 길이가 고르고 prefix를 공유하지 않는 요청만 받는 서비스라면 Least Request와 EPP의 차이는 작습니다. 긴 system prompt, RAG 문서, 멀티턴 대화처럼 prefix가 반복되고 출력 길이가 크게 흩어지는 서비스에서 차이가 커집니다.

EPP는 요청 경로에 놓이는 컴포넌트입니다. 요청마다 EPP 질의가 한 번 추가되고, EPP가 멈췄을 때의 동작을 정해야 합니다. 이 부분은 [3. Gateway API에서 EPP 연결](./3-gateway-api.md)에서 다룹니다.

## 참고 문서

1. [Introducing Gateway API Inference Extension (Kubernetes 블로그)](https://kubernetes.io/blog/2025/06/05/introducing-gateway-api-inference-extension/)
2. [Envoy 문서: Supported load balancers](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/load_balancers)
3. [llm-d Router architecture](https://github.com/llm-d/llm-d-router/blob/main/docs/architecture.md)

[^k8s-blog]: 참고 문서 1.
[^envoy-lb]: 참고 문서 2.
[^router-arch]: 참고 문서 3.
