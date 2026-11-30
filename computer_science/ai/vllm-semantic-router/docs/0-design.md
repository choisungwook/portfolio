# 0. 설계: kgateway와 vLLM Semantic Router로 만드는 LLM 라우팅과 지연 시간 측정

이 문서는 구현 전 설계입니다. 아래 시나리오와 기대 결과는 가설이며, 구현 세션에서 측정해 확인하거나 고칩니다. 버전별 동작은 2026년 11월 공식 문서 기준입니다.

## 이 핸즈온의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 프롬프트 내용으로 모델을 고르는 LLM 라우팅과, 그 라우팅이 늘리는 지연 시간 측정 |
| 쓰는 도구 | kgateway(Envoy 데이터 플레인), vLLM Semantic Router, vLLM 2개 인스턴스, `vllm bench serve`, Kubernetes probe |
| 입력 | `model: "auto"` 요청, 도메인이 다른 프롬프트 묶음, 요청률과 동시성을 바꾼 부하 |
| 작업 | 시나리오 1~5 |
| 달성할 것 | 같은 부하와 같은 대상 모델에서 "vLLM 직접 호출", "kgateway 경유", "kgateway + Semantic Router 경유"의 TTFT와 처리량 차이를 수치로 남기고, 차이가 어느 구간에서 생기는지 Envoy access log와 라우터 메트릭으로 나눠 설명 |

## 이 구성이 필요한지 먼저 따질 것

프롬프트 내용으로 모델을 고르는 라우팅은 공짜가 아닙니다. 요청마다 분류 모델이 한 번 더 돌고, 게이트웨이와 라우터라는 장애 지점이 2개 늘고, 라우터 설정과 분류 모델을 버전마다 따라가야 하는 운영 부담이 생깁니다. 그래서 도구를 고르기 전에 아래 기준으로 이 구성이 필요한 상황인지 먼저 따져야 한다고 판단했습니다.

| 기준 | 라우팅이 의미 있는 조건 | 더 단순한 대안 |
|---|---|---|
| 트래픽 구성 | 작은 모델로 충분한 요청이 전체에서 상당한 비율을 차지함 | 비율이 작으면 모든 요청을 한 모델로 보냄 |
| 비용 구조 | 큰 모델의 GPU 비용이 라우터와 게이트웨이 운영 비용보다 확실히 큼 | 모델이 1~2개뿐이고 GPU를 이미 고정으로 쓰면 아낄 것이 적음 |
| 선택 주체 | 클라이언트가 모델을 고를 수 없거나 고르게 하면 안 됨 | 클라이언트가 고를 수 있으면 `HTTPRoute` 헤더 매칭이나 모델별 endpoint로 충분함 |
| 지연 시간 여유 | 분류에 드는 시간을 TTFT SLO 안에 넣을 수 있음 | SLO가 빠듯하면 라우팅을 빼거나 키워드 signal만 씀 |

이 핸즈온의 실행 환경(GPU 1장, 모델 2개)은 위 조건 중 비용 구조를 만족하지 않습니다. 그래서 이 핸즈온은 "라우팅이 이득인가"가 아니라 "라우팅이 어떤 원리로 동작하고 지연 시간에 얼마를 더하는가"만 다룹니다. 이득 쪽(GPU 절감, 품질)은 운영 트래픽 분포와 평가셋이 있어야 판단할 수 있습니다.

## 이야기 순서

독자가 아는 것은 "Ingress로 서비스에 트래픽을 보낸다"입니다. 최종 목표는 같은 입구로 들어온 LLM 요청을 프롬프트 내용에 따라 다른 모델로 보내는 구성입니다. 그러려면 거꾸로 네 가지가 필요합니다.

1. 요청 본문을 읽고 헤더를 바꿀 수 있는 게이트웨이. kgateway가 맡습니다.
2. 본문을 분류해 모델을 고르는 판단 주체. Semantic Router가 Envoy 바깥의 ext_proc 서버로 붙습니다.
3. 판단을 넣은 대가를 재는 방법. 라우터는 요청 본문을 끝까지 모은 뒤 분류 모델을 돌리므로 TTFT가 늘어날 것으로 예상합니다. 얼마나 늘어나는지는 분류 모델 크기와 라우터가 CPU에서 도는지에 따라 달라서 문서만으로는 알 수 없고, `vllm bench serve`가 측정하는 값이 무엇인지 알아야 그 차이를 해석할 수 있습니다.
4. 새 Pod가 첫 요청에서 치르는 비용을 트래픽 전에 끝내는 방법. scale-out 직후 TTFT가 튀면 3에서 잰 값이 운영 중에 지켜지지 않으므로, vLLM 워밍업과 readiness 조건을 설계합니다.

## 기능 지도

요청이 들어와 모델이 응답하기까지 거치는 컴포넌트와, 각 컴포넌트를 다루는 문서 번호입니다.

```mermaid
flowchart LR
  bench["vllm bench serve"] -->|"POST /v1/chat/completions"| gw["kgateway Envoy proxy"]
  gw <-->|"ext_proc gRPC"| vsr["Semantic Router"]
  gw -->|"선택된 모델"| small["vLLM small model"]
  gw -->|"선택된 모델"| large["vLLM large model"]
  cp["kgateway controller"] -.->|"xDS"| gw
  bench -.->|"직접 호출 비교군"| small
  warm["워밍업 스크립트"] -.->|"Ready 전 더미 요청"| large
```

| 기능 | 도구 | 문서 |
|---|---|---|
| Gateway API로 트래픽 수신, 경로별 라우팅 | kgateway | [kgateway 이론](../../../../kubernetes/kgateway/docs/1-kgateway.md) |
| 프롬프트 분류와 모델 선택 | vLLM Semantic Router | [Semantic Router 설계](1-semantic-router-vllm.md) |
| 모델 서빙 | vLLM | [Semantic Router 설계](1-semantic-router-vllm.md) |
| 지연 시간과 처리량 측정 | `vllm bench serve` | [vllm bench 동작 원리](../../vllm-bench/docs/1-vllm-bench.md) |
| 첫 요청 비용 제거와 readiness 판단 | 워밍업 스크립트, `startupProbe`, `readinessProbe` | [vLLM 워밍업](../../vllm-warmup/docs/1-vllm-warmup.md) |

## 시나리오 순서

| 번호 | 시나리오 | 확인할 것 |
|---|---|---|
| 1 | kgateway로 vLLM 하나 노출 | Gateway 생성 시 Envoy Deployment가 자동으로 생기는지, HTTPRoute 하나로 `/v1` 경로의 요청이 vLLM에 전달되는지 |
| 2 | Semantic Router로 모델 선택 | 수학 프롬프트와 잡담 프롬프트가 서로 다른 vLLM으로 가는지, 응답의 `model` 필드와 라우터가 붙인 헤더 |
| 3 | `vllm bench serve` 기준선 | vLLM 직접 호출에서 요청률을 올릴 때 TTFT p99가 급격히 늘고 처리량이 더 오르지 않는 요청률 |
| 4 | 경유 계층별 비교 | 시나리오 3과 같은 부하를 kgateway 경유, Semantic Router 경유로 반복했을 때 TTFT 증가분. ITL은 라우터가 첫 토큰 이후에 끼어들지 않으므로 거의 같아야 한다는 가설 확인 |
| 5 | vLLM 워밍업 | Pod 재시작 직후 첫 요청 TTFT와 Ready까지 걸린 시간을 워밍업, compile cache, `--enforce-eager` 유무별로 비교. 부하 중 scale-out 실험은 GPU 여유가 있는 구성에서만 진행 |

시나리오 4의 가설은 "라우터 비용은 TTFT에만 더해지고 TPOT·ITL에는 나타나지 않는다"입니다. ext_proc가 요청 단계에서만 동작하도록 설정했을 때의 가설이며, 응답 body 처리까지 켜면 ITL에도 영향이 있을 수 있습니다. Envoy ext_proc의 기본 processing mode는 응답 헤더도 외부 서버로 보내는 것으로 알고 있어서, 이 값을 끄지 않으면 응답 헤더 왕복 1번이 TTFT에 더 들어갈 수 있습니다. kgateway `TrafficPolicy`의 기본값과 Semantic Router가 응답 단계 처리를 요구하는지는 확인 필요입니다.

시나리오 4에서 라우터 경유와 직접 호출을 비교하려면 두 측정의 대상 모델이 같아야 합니다. 수학 프롬프트가 섞인 부하를 라우터로 보내면 일부 요청이 large 모델로 가므로, TTFT 차이에 라우터 비용과 모델 크기 차이가 섞입니다. 그래서 라우터 비용을 재는 측정에서는 모든 프롬프트가 같은 모델로 분류되는 묶음(예: 잡담만)을 쓰고, 그 모델의 직접 호출과 비교합니다. 도메인이 섞인 부하는 라우팅이 동작하는지 보는 시나리오 2에서만 씁니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| kgateway controller | Gateway API와 kgateway CRD를 감시해 Envoy 설정으로 번역하고 xDS로 내려줌 |
| kgateway Envoy proxy | Gateway마다 생기는 Deployment. 클라이언트 요청을 받아 ext_proc 호출 후 backend로 전달 |
| Semantic Router | Envoy의 ext_proc 서버. 본문을 분류해 모델을 고르고 헤더와 `model` 필드를 바꿈 |
| vLLM small, large | 크기가 다른 모델 2개. OpenAI 호환 API 제공 |
| `vllm bench serve` | 클러스터 밖 또는 안의 클라이언트. 부하를 만들고 지연 시간을 클라이언트 쪽에서 측정 |

## 실행 환경

vLLM 두 개를 GPU에서 띄워야 하므로 로컬 노트북만으로는 부족합니다. 기본안은 EC2 GPU 인스턴스 1대에 kind 또는 k3s 단일 노드 클러스터를 올리는 구성입니다. GPU 1장에 vLLM 2개를 올리려면 인스턴스마다 `--gpu-memory-utilization`을 0.4 안팎으로 나눠야 하고, 두 인스턴스가 같은 GPU 연산 자원을 나눠 쓰므로 시나리오 4에서 서로의 지연 시간에 영향을 줄 수 있습니다. 측정의 깨끗함이 중요하면 GPU 2장 인스턴스를 쓰거나, 비교 측정 때는 한쪽 모델로만 부하를 보냅니다. 0.4라는 값은 모델 크기와 `--max-model-len`에 따라 달라지므로 구현 시 KV cache가 확보되는지 vLLM 기동 로그로 확인합니다.

같은 노드에 Envoy, Semantic Router, bench Pod까지 올라가므로 CPU 경합도 측정에 섞일 수 있습니다. 분류 모델이 CPU에서 돈다면 bench 클라이언트와 CPU를 나눠 쓰게 되므로, 각 Pod에 CPU request와 limit을 걸고 측정 중 노드 CPU 사용률을 함께 기록합니다.

시나리오 5의 scale-out 실험은 vLLM replica를 하나 더 띄워야 하는데, GPU 1장에 vLLM 2개를 올린 기본 환경에는 그만큼의 GPU 메모리가 남지 않습니다. 이 실험은 GPU 2장 인스턴스나 모델 하나만 띄운 별도 구성에서 진행합니다.

## 구현 계획

1. workspace 구조: `docs/setup.md`, `manifests/`(kgateway, vLLM, Semantic Router), `bench/`(부하 프롬프트와 실행 스크립트)
2. kgateway 설치와 Gateway, HTTPRoute
3. vLLM 2개 배포
4. Semantic Router 배포와 ext_proc 연결
5. `vllm bench serve`로 시나리오 3, 4 측정
6. 워밍업 entrypoint 스크립트와 probe 설정, 시나리오 5 측정
7. 측정값 반영, mermaid 렌더링, knowledge와 `docs/troubleshooting.md` 기록

## 미결정 사항

| 항목 | 후보 | 기본안 |
|---|---|---|
| 데이터 플레인 | kgateway Envoy + `GatewayExtension`(ExtProc), Envoy Gateway + `EnvoyExtensionPolicy`, agentgateway | kgateway Envoy. 이 핸즈온은 Envoy ext_proc 원리를 다루는 데 목적이 있어서. 다만 이 목적만으로는 Envoy Gateway를 탈락시킬 이유가 없어서, Envoy Gateway 대비 kgateway를 고른 근거는 아직 정리되지 않았습니다. agentgateway에는 Semantic Router 공식 연동 문서가 있으므로 Envoy 쪽 연동이 실패하면 전환 |
| 실행 환경 | EC2 GPU 1장, EC2 GPU 2장, CPU 전용 vLLM | EC2 GPU 1장. 비용을 줄이고 간섭은 문서에 조건으로 남김 |
| 모델 조합 | 같은 계열의 작은 모델과 큰 모델 | 같은 계열 2개. 계열이 다르면 tokenizer가 달라 bench의 토큰 수 비교가 흔들림 |
| bench 실행 위치 | 클러스터 밖, 클러스터 안 Pod | 클러스터 안 Pod. 노드 밖 네트워크 지연을 측정에서 뺌. 대신 같은 노드에서 CPU를 나눠 쓰므로 CPU 사용률을 함께 기록 |
| 라우터 장애 시 동작 | 요청 실패(fail closed), 라우터를 건너뛰고 기본 모델로 전달(fail open) | 정하지 않음. Envoy ext_proc의 `failure_mode_allow` 기본값은 false라서 라우터가 멈추면 모든 요청이 실패하는 쪽입니다. fail open은 가용성을 얻는 대신 라우터 장애를 알아채기 어려워지므로 메트릭과 알람이 함께 필요합니다. kgateway에서 이 값을 노출하는 필드는 확인 필요 |
