# 1. vLLM Semantic Router 설계: 프롬프트를 읽고 모델을 고르는 ext_proc 서버

vLLM Semantic Router는 Envoy의 External Processing(ext_proc) 서버입니다. Envoy가 요청 본문을 gRPC로 넘기면 라우터가 프롬프트를 분류해 모델을 고르고, 헤더와 본문의 `model` 필드를 바꿔 돌려줍니다. Envoy는 바뀐 헤더로 라우트를 다시 골라 해당 vLLM으로 요청을 보냅니다. 이 문서는 설계이며, 헤더 이름과 설정 키는 2026년 11월 공식 문서 기준이라 구현 시 버전에 맞춰 확인합니다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 프롬프트 내용 기반 모델 선택 |
| 쓰는 도구 | kgateway Envoy proxy, vLLM Semantic Router, vLLM 2개 |
| 입력 | `model: "auto"`인 수학 프롬프트와 잡담 프롬프트 |
| 작업 | [설계](0-design.md)의 시나리오 2 |
| 달성할 것 | 두 프롬프트가 서로 다른 vLLM으로 가는 것을 응답의 `model` 필드와 라우터 헤더로 확인 |

## Semantic Router가 하는 일과 하지 않는 일

익숙한 것에 빗대면 콜센터의 ARS입니다. 상담원(모델)을 직접 고르지 않고 용건을 말하면 ARS가 담당 부서로 연결합니다. Semantic Router는 프롬프트에서 신호(signal)를 뽑고, 신호를 조합한 규칙(decision)으로 모델을 고릅니다.

- signal은 프롬프트에서 뽑는 판단 재료입니다. 키워드 일치, 임베딩 유사도, BERT 계열 분류 모델의 도메인 판정이 있습니다.
- decision은 signal을 AND, OR로 묶은 규칙과 그 규칙이 맞을 때 쓸 모델 목록입니다. 설정의 `routing.decisions` 아래에 둡니다.
- 같은 파이프라인에 semantic cache, PII 탐지, jailbreak 탐지가 붙어 있습니다. 이 핸즈온의 첫 범위는 모델 선택이고 나머지는 확장 시나리오로 둡니다.

라우터가 하지 않는 것도 있습니다. 라우터는 vLLM 인스턴스의 부하나 KV cache 상태를 보지 않습니다. 같은 모델의 여러 replica 중 어디로 보낼지는 Gateway API Inference Extension의 endpoint picker나 일반 로드밸런싱이 맡는 영역입니다. Semantic Router는 "어떤 모델"을, endpoint picker는 "그 모델의 어느 Pod"를 고릅니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| ext_proc | Envoy가 요청과 응답의 헤더, 본문을 외부 gRPC 서버에 보내고 수정 지시를 받는 필터 | Semantic Router gRPC 50051 |
| processing mode | ext_proc가 어느 단계(요청 헤더, 요청 본문, 응답 헤더, 응답 본문)를 어떤 방식으로 보낼지 정하는 값 | 요청 본문 `BUFFERED` |
| signal | 프롬프트에서 뽑은 판단 재료 | 도메인 분류 결과 `math` |
| decision | signal 조합 규칙과 대상 모델 | `math` → large 모델 |
| auto 모델 | 클라이언트가 모델 선택을 라우터에 맡기는 모델 이름 | `"model": "auto"` |
| route cache | Envoy가 요청마다 한 번 계산해 둔 라우트 선택 결과 | 헤더 변경 후 다시 계산해야 함 |

## 모델 선택을 게이트웨이에서 하는 이유

모델마다 비용과 지연 시간이 다릅니다. 모든 요청을 큰 모델로 보내면 GPU를 많이 쓰고, 모든 요청을 작은 모델로 보내면 어려운 질문의 품질이 떨어집니다. 클라이언트가 직접 모델을 고르게 하면 클라이언트마다 분류 로직이 들어가고 기준이 서로 달라집니다.

게이트웨이에서 고르면 기준이 한 설정 파일로 관리되고, 모델을 바꿔도 클라이언트는 `auto`만 보내면 됩니다. 대가는 세 가지입니다.

- 지연 시간: Envoy가 요청 본문을 끝까지 모은 뒤 라우터가 분류 모델을 돌리므로, 그 시간이 첫 토큰 이전에 들어가 TTFT에 더해집니다. 분류 모델이 CPU에서 도는지 GPU에서 도는지, 프롬프트가 얼마나 긴지에 따라 크기가 달라서 문서만으로는 값을 알 수 없습니다.
- 가용성: 라우터가 요청 경로 위에 있으므로 라우터가 멈추면 요청도 멈춥니다. Envoy ext_proc의 `failure_mode_allow` 기본값은 false라서, 따로 설정하지 않으면 라우터 장애가 곧 모든 `auto` 요청의 실패입니다.
- 투명성: 클라이언트는 어느 모델이 답했는지 모른 채 응답을 받습니다. 분류가 틀려도 응답은 정상으로 오므로, 품질 저하가 에러로 드러나지 않습니다. 라우터 헤더와 응답 `model` 필드를 로그로 남겨야 사후에 설명할 수 있습니다.

그래서 모델이 2개뿐이고 클라이언트가 어떤 모델을 쓸지 스스로 알 수 있는 환경이라면, 헤더 매칭이나 모델별 endpoint가 더 단순한 선택일 수 있습니다. 이 핸즈온의 목적은 라우터가 필요한 상황을 증명하는 데 있지 않고, 라우터를 넣었을 때의 동작 원리와 지연 시간 비용을 정리하는 데 있습니다.

## 대안 비교

| 방식 | 판단 근거 | 장점 | 한계 |
|---|---|---|---|
| 클라이언트가 모델 지정 | 클라이언트 로직 | 게이트웨이 비용 없음 | 기준이 클라이언트마다 다름 |
| HTTPRoute 헤더 매칭 | 클라이언트가 보낸 헤더 | Gateway API만으로 가능 | 결국 클라이언트가 고름 |
| LLM으로 분류 | 작은 LLM의 판정 | 유연함 | 분류에 LLM 추론 1번이 통째로 들어가 TTFT가 크게 늘 것으로 예상(값은 확인 필요) |
| Semantic Router | BERT 계열 분류기, 임베딩, 키워드 | LLM보다 가벼운 모델로 분류, 규칙을 설정으로 관리 | 분류 모델이 틀리면 잘못된 모델로 감. 분류기 학습 범위 밖 도메인은 약함. 분류 모델 파일과 라우터 설정을 버전마다 함께 관리해야 함 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| Envoy proxy | 요청 본문을 모아 ext_proc로 전달, 응답받은 헤더로 라우트 재계산 |
| `GatewayExtension`(ExtProc) | Semantic Router gRPC Service를 kgateway에 등록 |
| `TrafficPolicy` | `/v1` 라우트에 ext_proc를 연결하고 processing mode 지정 |
| Semantic Router | signal 추출, decision 평가, 헤더와 `model` 필드 수정 |
| `HTTPRoute` | 라우터가 붙인 헤더 값으로 vLLM Service를 고름 |
| vLLM small, large | `--served-model-name`으로 decision의 모델 이름과 맞춘 OpenAI 호환 서버 |

## 흐름

`model: "auto"` 요청 하나가 large 모델로 가기까지의 순서입니다.

```mermaid
sequenceDiagram
  participant C as 클라이언트
  participant E as Envoy proxy
  participant R as Semantic Router
  participant L as vLLM large
  C->>E: POST /v1/chat/completions, model auto
  E->>R: request_headers
  R-->>E: 계속
  E->>R: request_body (BUFFERED)
  Note over R: signal 추출 후 decision 평가, math 판정
  R-->>E: 헤더 추가, model 필드를 large로 교체, route cache 초기화
  Note over E: 바뀐 헤더로 HTTPRoute 재평가
  E->>L: 수정된 요청
  L-->>C: 스트리밍 응답
```

설계에서 놓치기 쉬운 부분은 route cache입니다. Envoy는 요청 헤더를 받은 시점에 라우트를 계산해 둡니다. 라우터가 본문을 보고 헤더를 추가해도 route cache를 비우지 않으면 Envoy는 처음 계산한 라우트로 요청을 보냅니다. ext_proc 응답의 `clear_route_cache` 처리와 kgateway `TrafficPolicy`에서 이 동작을 어떻게 설정하는지가 구현 첫 단계의 확인 항목입니다.

## 실습 설계

구현 세션에서 아래 순서로 진행합니다. 명령과 출력은 구현 후 채웁니다.

1. vLLM small과 large를 각각 `--served-model-name`으로 띄우고, kgateway 없이 Service로 직접 호출해 두 모델이 응답하는지 확인합니다.
2. 라우터가 붙이는 헤더 값으로 Service를 고르는 `HTTPRoute`를 만들고, 헤더를 손으로 넣은 요청이 기대한 모델로 가는지 확인합니다. 라우터 없이 라우팅 규칙만 먼저 검증하려는 단계입니다.
3. Semantic Router를 배포하고 `routing.decisions`에 `math` → large, 기본값 → small을 둡니다.
4. `GatewayExtension`과 `TrafficPolicy`로 ext_proc를 연결합니다.
5. 수학 프롬프트와 잡담 프롬프트를 `model: "auto"`로 보내고, 응답의 `model` 필드와 라우터 헤더를 대조합니다.

헤더 이름은 문서마다 다르게 적혀 있습니다. 일부 문서는 `x-selected-model`을, agentgateway 연동 문서는 `x-vsr-selected-model`과 `x-vsr-*` 진단 헤더를 씁니다. 배포한 버전의 응답 헤더로 확인합니다.

## 부록. 설계 단계에서 정리한 판단

- 라우팅 결과가 맞는지는 응답이 왔다는 것만으로 판단할 수 없습니다. 두 모델 모두 대부분의 질문에 그럴듯하게 답하므로, 응답의 `model` 필드와 vLLM 쪽 요청 로그를 함께 봐야 합니다.
- semantic cache를 켜면 같은 프롬프트를 반복하는 벤치마크에서 cache hit 요청이 vLLM을 거치지 않으므로 결과가 왜곡됩니다. 시나리오 4의 측정에서는 cache를 끄거나 프롬프트를 겹치지 않게 만듭니다. agentgateway 문서 기준으로 cache는 요청마다 고유한 `X-Request-ID`가 필요하다는 점도 확인 대상입니다.
- 분류기가 틀리는 비율은 이 핸즈온의 측정 범위가 아닙니다. 라우팅 품질은 별도 평가셋이 필요하고, 이 핸즈온은 라우팅이 동작하는 원리와 비용을 다룹니다. 수학 프롬프트 몇 개가 large로 갔다는 것은 라우팅이 동작한다는 증거일 뿐, 분류가 정확하다는 증거는 아닙니다.
- 라우터 Pod의 CPU와 메모리 요구량, 분류 모델을 기동 시 내려받는지 이미지에 포함하는지는 확인 필요입니다. 기동 시 내려받는 방식이면 외부 저장소 장애나 네트워크 정책이 라우터 기동 실패로 이어질 수 있습니다.

## 참고 문서

1. [vLLM Semantic Router: Signal Driven Decision (arXiv 2603.04444)](https://arxiv.org/abs/2603.04444)
2. [Getting started with vLLM Semantic Router Athena release (Red Hat Developer)](https://developers.redhat.com/articles/2026/03/25/getting-started-vllm-semantic-router-athena-release)
3. [agentgateway: vLLM Semantic Router integration](https://agentgateway.dev/docs/kubernetes/latest/integrations/llm/routing/vllm-semantic-router/)
4. [AIBrix: vLLM Semantic Router](https://aibrix.readthedocs.io/latest/features/semantic-router.html)
5. [Envoy External Processing filter](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/ext_proc_filter)
