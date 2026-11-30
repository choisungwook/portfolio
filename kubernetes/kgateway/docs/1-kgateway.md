# 1. kgateway 이론: Gateway API를 Envoy 설정으로 번역하는 컨트롤 플레인

kgateway는 Kubernetes Gateway API 구현체입니다. 사용자가 `Gateway`와 `HTTPRoute`를 만들면 kgateway controller가 그것을 Envoy 설정으로 번역해 xDS로 내려주고, Envoy proxy가 트래픽을 처리합니다. 이 문서는 kgateway v2.2(2026년 11월 기준)를 대상으로 합니다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Gateway API 리소스로 외부 트래픽을 클러스터 안 서비스에 연결 |
| 쓰는 도구 | kgateway controller, Envoy proxy |
| 입력 | `GatewayClass`, `Gateway`, `HTTPRoute` |
| 작업 | [vLLM Semantic Router 설계](../../../computer_science/ai/vllm-semantic-router/docs/0-design.md)의 시나리오 1 |
| 달성할 것 | 리소스 하나를 만들었을 때 controller와 Envoy 사이에서 무슨 일이 일어나는지 설명할 수 있음 |

## kgateway가 하는 일과 하지 않는 일

ingress-nginx에 빗대면 이해가 빠릅니다. ingress-nginx controller는 `Ingress`를 읽어 `nginx.conf`를 다시 만들고 nginx를 reload합니다. kgateway도 Kubernetes 리소스를 읽어 proxy 설정을 만든다는 점은 같지만, 두 가지가 다릅니다.

- 입력이 `Ingress`가 아니라 Gateway API입니다. 인프라 담당자가 `Gateway`(어느 포트로 받을지)를, 서비스 담당자가 `HTTPRoute`(어느 경로를 어디로 보낼지)를 나눠 관리하도록 리소스가 쪼개져 있습니다.
- 설정 전달이 파일 reload가 아니라 xDS입니다. controller가 gRPC 스트림으로 설정을 Envoy에 보내고, Envoy는 프로세스를 다시 띄우지 않고 설정을 바꿉니다. route나 cluster 변경은 기존 연결을 유지한 채 반영되지만, listener 자체가 바뀌면 Envoy는 기존 listener의 연결을 drain한 뒤 교체하므로 모든 변경이 연결에 영향이 없는 것은 아닙니다. 바뀐 부분만 보내는지는 xDS 변형(State of the World, Delta)과 kgateway 설정에 따라 다르므로 확인 필요입니다.

kgateway는 Gloo Gateway(Solo.io)의 오픈소스 부분이 이름을 바꿔 CNCF에 기증된 프로젝트입니다. Gloo가 처음부터 Envoy 위에 만든 게이트웨이였으므로 kgateway의 기본 데이터 플레인도 Envoy입니다.

kgateway가 다루지 않는 것도 분명히 해야 합니다. v2.2부터 Envoy 기반 kgateway에는 AI 전용 기능(LLM provider 연결, 프롬프트 가드, Inference Extension)이 없습니다. v2.1에서 deprecated로 표시됐고 v2.2에서 `TrafficPolicy`의 AI 정책과 `spec.kube.aiExtension` 필드가 제거됐습니다. AI 기능은 Rust로 작성된 별도 데이터 플레인인 agentgateway로 옮겨 갔고, agentgateway는 v2.2에서 controller와 Helm chart, API 그룹(`agentgateway.dev`)까지 분리됐습니다. 그래서 이 핸즈온에서 kgateway는 "본문을 외부 서버에 보여 주고 결과대로 라우팅하는 범용 게이트웨이"로만 쓰고, 모델 선택 판단은 Semantic Router에 맡깁니다.

이 변화는 Day-2 운영 관점에서도 의미가 있습니다. v2.1에서 deprecated, v2.2에서 제거까지 마이너 버전 1번 간격이었으므로, AI 관련 필드를 쓰던 구성은 업그레이드할 때 manifest를 다시 써야 했을 것입니다. 이 핸즈온이 kgateway의 범용 기능(ext_proc)만 쓰는 이유 중 하나도 이처럼 빠르게 바뀌는 영역에 덜 묶이기 위해서입니다. 다만 `GatewayExtension`과 `TrafficPolicy` 자체도 kgateway 전용 CRD라서 버전 간 변경이 없다고 단정할 수는 없습니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| GatewayClass | 어떤 controller가 Gateway를 구현할지 지정 | `kgateway` |
| Gateway | 리스너(포트, 프로토콜) 정의. kgateway는 Gateway마다 Envoy Deployment를 만듦 | `llm-gateway`, 포트 8080 |
| HTTPRoute | 경로와 헤더 조건으로 backend를 고르는 규칙 | `/v1` → `vllm-small` Service |
| xDS | Envoy가 listener, route, cluster 설정을 gRPC로 받는 API 묶음 | controller → Envoy |
| 컨트롤 플레인 | 설정을 계산해 내려주는 쪽 | kgateway controller |
| 데이터 플레인 | 클라이언트 요청을 처리하는 쪽 | Envoy proxy Pod |
| GatewayExtension | kgateway CRD. ExtProc, ExtAuth, RateLimit 같은 외부 서버를 등록 | Semantic Router gRPC 서비스 |
| TrafficPolicy | kgateway CRD. Route나 Gateway에 timeout, 헤더 조작, ext_proc 같은 정책을 붙임 | ext_proc를 `/v1` 라우트에 연결 |

## 게이트웨이를 별도 계층으로 두는 이유

LLM 서버 앞에 게이트웨이가 없으면 라우팅 판단이 클라이언트로 갑니다. 클라이언트가 모델별 endpoint를 알고 있어야 하고, 모델을 바꾸거나 늘릴 때마다 클라이언트 설정을 고쳐야 합니다. 인증, 요청 제한, 관측도 vLLM 인스턴스마다 따로 붙여야 합니다.

게이트웨이를 두면 클라이언트는 endpoint 하나만 알고, 뒤의 모델 구성은 `HTTPRoute`와 정책으로 바뀝니다. 대가도 있습니다. 홉이 하나 늘어 지연 시간이 더해지고, 게이트웨이가 멈추면 모든 모델 호출이 실패하므로 Envoy replica 수와 PodDisruptionBudget을 운영에서 챙겨야 합니다. 이 핸즈온의 단일 노드 환경은 이 가용성 문제를 다루지 않고, 늘어나는 지연 시간만 [vLLM Semantic Router 설계](../../../computer_science/ai/vllm-semantic-router/docs/0-design.md)의 시나리오 4에서 잽니다.

반대로 클라이언트가 하나뿐이고 모델 endpoint가 거의 바뀌지 않는다면 게이트웨이 없이 Service를 직접 호출하는 편이 단순합니다. 게이트웨이의 이점은 클라이언트와 모델 구성이 많아지고 자주 바뀔수록 커집니다.

## 대안 비교

| 구현 | 데이터 플레인 | 이 핸즈온 관점의 차이 |
|---|---|---|
| ingress-nginx | nginx | Gateway API가 아니라 `Ingress`. 본문을 외부 서버에 보내 판단을 받는 표준 방법이 없음. 프로젝트 유지보수 종료가 발표되어 새 구성에 고르기 어려움(일정은 공식 공지로 확인 필요) |
| Envoy Gateway | Envoy | Envoy 프로젝트 공식 구현. `EnvoyExtensionPolicy`로 ext_proc 지원. Envoy AI Gateway가 이 위에서 동작 |
| Istio | Envoy | 서비스 메시까지 포함. 게이트웨이만 필요하면 설치 범위가 큼 |
| kgateway | Envoy | `GatewayExtension`과 `TrafficPolicy`로 ext_proc 지원. AI 기능은 agentgateway로 분리 |
| agentgateway | Rust 자체 proxy | LLM, MCP, A2A 전용 기능. Semantic Router 공식 연동 문서 있음 |

같은 Envoy를 쓰는 구현끼리는 ext_proc라는 Envoy 기능을 각자의 CRD로 노출하는 방식만 다릅니다. 그래서 Semantic Router 입장에서는 Envoy Gateway든 kgateway든 같은 gRPC 요청을 받습니다.

이 표만으로는 kgateway와 Envoy Gateway 중 하나를 고를 근거가 부족합니다. "Envoy ext_proc 원리를 본다"는 목적은 두 구현 모두 만족하기 때문입니다. 둘을 가르는 기준은 CRD가 ext_proc 옵션(processing mode, `failure_mode_allow`, route cache 처리)을 얼마나 노출하는지, 릴리스 주기와 업그레이드 시 API 변경 빈도 같은 Day-2 항목일 것으로 예상하지만, 아직 비교하지 않았습니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| kgateway controller | Gateway API와 kgateway CRD 감시, 내부 표현(IR)으로 변환, xDS 서버 역할 |
| Envoy proxy Deployment | Gateway마다 생성. xDS로 받은 설정대로 요청 처리 |
| `GatewayParameters` | 생성될 Envoy Deployment의 replica, 리소스, 이미지 같은 값을 조정 |
| backend Service | HTTPRoute가 가리키는 Kubernetes Service. 이 실습에서는 vLLM |

## 흐름

`Gateway`와 `HTTPRoute`를 적용했을 때 설정이 Envoy에 반영되고 요청이 처리되는 순서입니다.

```mermaid
sequenceDiagram
  participant U as 운영자
  participant API as kube-apiserver
  participant C as kgateway controller
  participant E as Envoy proxy
  participant V as vLLM Service
  U->>API: Gateway, HTTPRoute 적용
  API-->>C: watch 이벤트
  C->>API: Gateway용 Envoy Deployment와 Service 생성
  C->>C: Gateway API 리소스를 IR로 변환
  C->>E: xDS로 listener, route, cluster 전송
  Note over E: route, cluster 변경은 연결 유지한 채 교체
  E->>V: 클라이언트 요청 전달
```

## 부록. 설계 단계에서 정리한 판단

- kgateway를 고른 이유는 Envoy ext_proc 원리를 직접 다루기 위해서입니다. AI 기능이 이미 들어간 게이트웨이를 원하면 agentgateway가 맞는 선택일 수 있습니다. 어느 쪽이든 Semantic Router는 게이트웨이 밖의 별도 서버로 붙으므로, 구현을 고르기 전에 정할 기준은 "게이트웨이 내장 AI 기능(provider 연결, 토큰 기반 요청 제한 등)이 필요한가, 범용 게이트웨이와 외부 판단 서버면 충분한가"입니다. agentgateway가 Semantic Router와 어떤 프로토콜로 연동하는지는 확인 필요입니다.
- kgateway 문서는 Envoy 기반과 agentgateway 기반이 경로로 나뉩니다(`kgateway.dev/docs/envoy/...`, `agentgateway.dev`). 검색으로 찾은 예제가 어느 데이터 플레인 기준인지 확인하지 않으면 존재하지 않는 필드를 쓰게 됩니다.
- 한 클러스터에서 두 데이터 플레인을 같이 쓰려면 v2.1 문서는 데이터 플레인마다 controller를 따로 두라고 안내합니다. v2.2에서 agentgateway controller가 분리된 뒤에도 같은 안내가 유효한지는 확인 필요입니다.

## 참고 문서

1. [kgateway v2.1 release (CNCF blog)](https://www.cncf.io/blog/2025/11/18/kgateway-v2-1-is-released/)
2. [kgateway v2.2 release blog](https://kgateway.dev/blog/kgateway-v2.2-release-blog/)
3. [kgateway v2.2 release notes](https://kgateway.dev/docs/envoy/2.2.x/reference/release-notes/)
4. [agentgateway architecture](https://agentgateway.dev/docs/kubernetes/latest/about/architecture/)
5. [Project spotlight: kgateway (CNCF blog)](https://www.cncf.io/blog/2025/07/23/project-spotlight-kgateway/)
