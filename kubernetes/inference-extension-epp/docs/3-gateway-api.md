# 3. Gateway API에서 EPP 연결: InferencePool이 Service 자리를 대신한다

Gateway API에서 EPP를 쓰는 방법은 `HTTPRoute`의 backend를 `Service`에서 `InferencePool`로 바꾸는 것입니다. `InferencePool`은 모델 서버 Pod 묶음과 그 묶음을 담당하는 EPP를 함께 가리킵니다. 이 문서는 리소스 구성과 Gateway와 EPP 사이의 프로토콜을 정리합니다. 실제 클러스터에 적용해 보지는 않았고, API 버전과 필드는 2026년 12월 공식 문서 기준입니다.

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | Gateway API 리소스로 EPP를 요청 경로에 연결 |
| 사용 도구 | Gateway API, Gateway API Inference Extension, llm-d Router |
| 입력 | `HTTPRoute`, `InferencePool` manifest |
| 작업 | manifest와 프로토콜 읽기. 클러스터 실습 없음 |
| 달성할 것 | 요청이 Gateway에서 EPP를 거쳐 Pod에 닿는 경로와, EPP 장애 시 동작을 설명할 수 있는 상태 |

## 프로젝트 사이의 경계

이름이 비슷한 프로젝트가 여럿이라 역할부터 나눕니다.

| 프로젝트 | 맡는 것 |
| --- | --- |
| Gateway API | `Gateway`, `HTTPRoute` |
| Gateway API Inference Extension | `InferencePool` API, Endpoint Picker Protocol, conformance test |
| llm-d Router | EPP 구현체, `InferenceObjective`, EPP 설정(`EndpointPickerConfig`) |
| Gateway 구현체 | `InferencePool`을 읽어 Envoy 같은 프록시에 EPP 호출을 설정 |

EPP 구현은 Inference Extension 저장소에서 시작했다가 `llm-d/llm-d-router`로 옮겨졌습니다. Inference Extension 저장소에는 API와 프로토콜, conformance용 경량 EPP가 남아 있습니다[^gaie-readme]. 예전 문서의 `llm-d-inference-scheduler`는 llm-d Router의 이전 이름입니다. 프로토콜이 공개돼 있으므로 EPP는 llm-d Router가 아닌 다른 구현으로 바꿀 수 있습니다.

### 용어

| 용어 | 뜻 | 이 문서의 예 |
| --- | --- | --- |
| `InferencePool` | 같은 모델을 서빙하는 Pod 묶음과 담당 EPP를 선언하는 리소스. `HTTPRoute`의 backend가 됨 | `vllm-qwen3-32b` |
| Endpoint Picker Protocol | 프록시와 EPP가 주고받는 규약. Envoy ext_proc 위에서 동작 | `x-gateway-destination-endpoint` |
| ext_proc | Envoy가 요청의 헤더와 본문을 외부 gRPC 서버에 보내고 수정 지시를 받는 필터 | EPP의 gRPC 9002 |
| `failureMode` | EPP가 응답하지 못할 때 프록시가 할 일 | `FailOpen`, `FailClose` |
| `InferenceObjective` | 요청의 우선순위를 선언하는 리소스 | `priority: 2` |

## Service 대신 InferencePool을 backend로 두는 이유

`Service`는 Pod 주소 목록만 제공하고 선택은 프록시의 로드밸런싱 방식에 맡깁니다. [1. EPP가 필요한 이유](./1-why-epp.md)에서 본 대로 프록시가 가진 정보로는 LLM 요청을 잘 나눌 수 없습니다. `InferencePool`은 "이 Pod 묶음으로 가는 요청은 이 EPP에게 물어서 보낸다"는 선언을 backend 자체에 넣습니다. Route를 쓰는 쪽은 backend 종류만 바꾸면 되고, Pod 선택 로직은 Gateway 구현체와 무관하게 EPP 한 곳에 모입니다.

같은 일을 Envoy 설정으로 직접 구성할 수도 있습니다. llm-d Router는 Gateway API 없이 Envoy를 직접 띄우는 standalone 방식도 제공합니다. Gateway API 방식은 Gateway 구현체가 conformance를 통과한 범위에서 프록시 설정을 대신 만들어 주는 대신, 구현체가 `InferencePool`을 지원해야 합니다.

## 리소스 구성

`InferencePool`은 Pod를 label로 고르고, 모델 서버 포트와 EPP의 Service를 가리킵니다. 공식 문서의 예시입니다[^pool-doc].

```yaml
apiVersion: inference.networking.k8s.io/v1
kind: InferencePool
metadata:
  name: vllm-qwen3-32b
spec:
  selector:
    matchLabels:
      app: vllm-qwen3-32b
  targetPorts:
    - number: 8000
  endpointPickerRef:
    name: vllm-qwen3-32b-epp
    port:
      number: 9002
    failureMode: FailOpen
```

`HTTPRoute`는 `backendRefs`의 `group`과 `kind`로 `InferencePool`을 지정합니다. 공식 구현 가이드의 예시에 `apiVersion`을 붙이고, backend 이름을 위 `InferencePool`의 이름으로 맞췄습니다[^impl-guide].

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: llm-route
spec:
  parentRefs:
    - group: gateway.networking.k8s.io
      kind: Gateway
      name: inference-gateway
  rules:
    - backendRefs:
        - group: inference.networking.k8s.io
          kind: InferencePool
          name: vllm-qwen3-32b
      matches:
        - path:
            type: PathPrefix
            value: /
```

`failureMode`는 판단이 필요한 값입니다. 기본값은 `FailClose`이고 EPP가 응답하지 못하면 프록시가 요청을 버립니다. `FailOpen`이면 프록시가 스스로 Pod를 골라 보냅니다. `FailOpen`은 EPP 장애가 전체 장애로 번지는 것을 막지만, 그동안 요청은 1번 문서에서 본 프록시의 방식으로 나뉘고 EPP의 우선순위 제어도 거치지 않습니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| Gateway 구현체의 controller | `HTTPRoute`와 `InferencePool`을 읽어 프록시에 ext_proc 필터와 EPP 주소를 설정 |
| 프록시 (Envoy) | 요청의 헤더와 본문을 EPP에 보내고, EPP가 돌려준 주소로 요청을 전달 |
| EPP | `InferencePool`의 selector로 Pod를 찾고, metric을 수집하고, 요청마다 Pod를 선택 |
| 모델 서버 | 추론 실행, metric 노출 |

## 흐름

요청 하나가 처리되는 동안 프록시와 EPP가 주고받는 내용입니다[^epp-protocol].

```mermaid
sequenceDiagram
    participant C as 클라이언트
    participant G as 프록시 (Envoy)
    participant E as EPP
    participant P as 모델 서버 Pod
    loop 기본 50ms 주기
        E->>P: metric 수집
    end
    C->>G: POST /v1/chat/completions
    G->>E: ext_proc 요청 헤더와 본문
    E->>E: filter, scorer, picker
    E-->>G: x-gateway-destination-endpoint = Pod IP와 포트
    G->>P: 지정된 주소로 전달
    P-->>G: 응답 스트림
    G->>E: ext_proc 응답 헤더와 본문
    G-->>C: 응답 스트림
```

EPP는 선택한 주소를 `x-gateway-destination-endpoint` 헤더와 `envoy.lb` namespace의 dynamic metadata에 같은 key로 넣어 돌려줍니다. 값은 `ip:port` 하나이거나 쉼표로 이은 목록이고, 프록시는 목록의 앞에서부터 유효한 주소를 씁니다. 프록시가 이 값으로 라우팅하는 방법은 프로토콜이 정하지 않습니다. llm-d Router의 standalone Envoy 설정은 `ORIGINAL_DST` cluster가 이 헤더의 주소로 연결하도록 구성합니다[^standalone].

EPP가 요청을 받지 않는 경우도 프로토콜에 있습니다. 준비된 Pod가 없으면 503을, 부하가 높아 버려야 하는 요청이면 429를 프록시를 통해 즉시 응답합니다.

EPP가 수집하는 vLLM metric은 다음과 같습니다[^model-server].

| 신호 | vLLM metric |
| --- | --- |
| 대기 중 요청 수 | `vllm:num_requests_waiting` |
| 실행 중 요청 수 | `vllm:num_requests_running` |
| KV cache 사용률 | `vllm:kv_cache_usage_perc` |
| LoRA adapter 상태 | `vllm:lora_requests_info` |

## 포화 상태에서 EPP가 하는 일

[2. 요청이 계속 들어올 때의 비교](./2-continuous-load.md)에서 용량을 넘는 부하에는 어떤 라우팅도 대기열을 없애지 못했습니다. EPP는 이 상황에서 어느 요청을 먼저 포기할지 정하는 자리이기도 합니다.

`InferenceObjective`는 요청에 우선순위를 붙입니다. llm-d Router가 제공하는 manifest의 예시입니다[^objective].

```yaml
apiVersion: llm-d.ai/v1alpha2
kind: InferenceObjective
metadata:
  name: base-model
spec:
  priority: 2
  poolRef:
    group: inference.networking.k8s.io
    name: vllm-qwen3-32b
```

`priority`를 지정하지 않으면 0이고 음수도 쓸 수 있습니다. 기본 동작에서 EPP는 pool이 포화했다고 판단하면 우선순위가 음수인 요청을 429로 즉시 거절하고, 나머지 요청은 그대로 모델 서버로 보냅니다. 포화 판단의 기본 기준은 시뮬레이션에 쓴 값과 같은 대기열 5, KV cache 사용률 0.8입니다[^flow-control].

flow control 기능을 켜면 EPP가 요청을 자기 안의 대기열에 잡아 두고 우선순위 순으로 내보냅니다. 이 기능은 기본으로 꺼져 있습니다. 모델 서버의 대기열에 한번 들어간 요청은 EPP가 다른 Pod로 옮길 수 없어서, 보내기 전에 EPP 쪽에서 기다리게 하는 설계입니다.

## 부록. 실무에서 얻는 것

`InferencePool`을 지원하는 Gateway 구현체부터 확인해야 합니다. 2026년 12월 공식 conformance 목록에는 Alibaba Cloud ACK Gateway, Istio, agentgateway, Higress, NGINX Gateway Fabric이 있습니다[^implementations]. 목록은 최근 conformance 보고서가 없는 구현체를 빼는 방식으로 관리되므로 도입 시점에 다시 확인합니다. kgateway는 AI 기능을 agentgateway로 분리했고, 배경은 [kgateway 이론](../../kgateway/) 핸즈온에 있습니다.

EPP가 고르는 것은 한 모델의 여러 Pod 중 하나입니다. 프롬프트 내용에 따라 어느 모델로 보낼지는 다른 계층의 일이고 [vLLM Semantic Router](../../../computer_science/ai/vllm-semantic-router/) 핸즈온에서 다룹니다.

llm-d는 같은 `InferencePool`과 프로토콜 위에 기능을 더한 구성입니다. vLLM이 KV cache 변경을 이벤트로 알려 EPP가 cache 위치를 추정이 아니라 사실로 아는 precise prefix cache 방식과, prefill과 decode를 서로 다른 Pod에서 실행하는 구성이 있습니다[^precise]. 2번 문서의 시뮬레이션에서 EPP가 cache 위치를 정확히 안다고 둔 가정은 이 precise 방식에 가깝습니다.

GPU 없이 이 경로를 실제 클러스터에서 확인하려면 llm-d가 제공하는 vLLM 시뮬레이터(`llm-d-inference-sim`)를 모델 서버 자리에 두는 방법이 있습니다. 이 핸즈온에서는 실행해 보지 않았습니다.

## 참고 문서

1. [Gateway API Inference Extension README](https://github.com/kubernetes-sigs/gateway-api-inference-extension/blob/main/README.md)
2. [InferencePool API 문서](https://gateway-api-inference-extension.sigs.k8s.io/api-types/inferencepool/)
3. [Inference Extension 구현 가이드](https://gateway-api-inference-extension.sigs.k8s.io/guides/implementers/)
4. [Endpoint Picker Protocol](https://github.com/kubernetes-sigs/gateway-api-inference-extension/tree/main/docs/proposals/004-endpoint-picker-protocol)
5. [llm-d Router standalone chart values](https://github.com/llm-d/llm-d-router/blob/main/config/charts/llm-d-router-standalone/values.yaml)
6. [Model Server Protocol](https://github.com/kubernetes-sigs/gateway-api-inference-extension/tree/main/docs/proposals/003-model-server-protocol)
7. [llm-d Router의 InferenceObjective 타입 정의](https://github.com/llm-d/llm-d-router/blob/main/apix/v1/inferenceobjective_types.go)
8. [llm-d flow control 문서](https://github.com/llm-d/llm-d/blob/main/docs/architecture/router/flow-control.md)
9. [Inference Extension Gateway 구현체 목록](https://gateway-api-inference-extension.sigs.k8s.io/implementations/gateways/)
10. [llm-d prefix cache aware routing 문서](https://github.com/llm-d/llm-d/blob/main/docs/architecture/kv-management/prefix-cache-aware-routing.md)

[^gaie-readme]: 참고 문서 1.
[^pool-doc]: 참고 문서 2.
[^impl-guide]: 참고 문서 3.
[^epp-protocol]: 참고 문서 4.
[^standalone]: 참고 문서 5.
[^model-server]: 참고 문서 6.
[^objective]: 참고 문서 7.
[^flow-control]: 참고 문서 8.
[^implementations]: 참고 문서 9.
[^precise]: 참고 문서 10.
