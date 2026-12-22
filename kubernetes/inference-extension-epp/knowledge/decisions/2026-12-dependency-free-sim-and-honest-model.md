---
type: Decision
title: EPP 시뮬레이션은 의존성 없는 HTML 하나로 만들고, EPP에 불리한 결과도 모델을 고치지 않고 그대로 문서에 쓴다
description: 3D 시뮬레이션의 구현 방식, 모델 가정, 수치의 출처를 정한 이유
tags: [kubernetes, gateway-api, inference-extension, epp, llm-d, simulation]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-22T02:30:00Z }
sources:
  - id: viz
    resource: ../../viz/index.html
    title: 시뮬레이션 모델과 3D 렌더러
  - id: measure
    resource: ../../scripts/measure.mjs
    title: 모델을 Node.js에서 실행하는 측정 스크립트
---

## 결정

- `viz/index.html`은 three.js 같은 라이브러리와 CDN 없이 Canvas 2D에 직접 투영해 그린다[^viz].
- 시뮬레이션 모델은 HTML의 `SIM-BEGIN`과 `SIM-END` 주석 사이에 화면 코드와 분리해 두고, `scripts/measure.mjs`가 그 구간을 그대로 읽어 실행한다[^measure]. 문서의 수치는 이 스크립트의 출력만 쓴다.
- EPP의 가중치(대기열 2, KV cache 2, prefix 3)와 포화 기준(대기열 5, KV cache 0.8)은 llm-d Router chart 기본값을 쓴다. Least Request는 Envoy의 P2C가 아니라 전체 Pod 중 최소를 고르게 했다.
- EPP의 prefix 점수는 Pod의 실제 cache 상태로 계산한다.
- 초당 0.9건에서 EPP의 TTFT p95가 Least Request보다 긴 결과는 모델을 조정하지 않고 문서 2에 원인(prefix 가중치)과 함께 적는다.

## 이유

- 요구가 "외부 API 없이"였고, CDN을 쓰는 선례(`kubernetes/pod-level-resources/viz`)는 오프라인에서 열리지 않는다. 장면이 상자와 공뿐이라 직접 투영으로 충분했다.
- 모델을 두 곳에 복사하면 화면과 문서의 수치가 어긋난다. 한 파일에서 구간을 잘라 실행하면 장면 6의 표와 스크립트 출력이 항상 같다.
- 비교 대상을 약하게 만들면 EPP가 필요한 이유의 근거가 약해진다. Least Request에 실제보다 많은 정보를 줘도 cache hit 차이가 남는다는 것이 이 핸즈온의 논거다.
- EPP가 자기 기록으로 prefix 위치를 추정하게 했을 때, 화면의 cache 타일과 점수표의 prefix 점수가 어긋나 보여 학습자가 혼란스러웠다. 추정과 실제의 차이는 문서 2의 가정 표와 문서 3의 precise 방식 설명으로 옮겼다.
- prefix 가중치가 중앙값과 꼬리 지연을 맞바꾸는 것은 실제 운영에서도 판단이 필요한 지점이라, 숨기지 않고 `--prefix` 옵션으로 재현할 수 있게 했다.
- 실제 클러스터 실습은 하지 않았다. 확장할 때는 GPU 없이 쓸 수 있는 `llm-d-inference-sim` 경로부터 검토한다. EPP 구현이 2026년에 Inference Extension 저장소에서 `llm-d/llm-d-router`로 옮겨졌으므로 설치 문서는 llm-d 쪽을 기준으로 찾는다.
