---
type: Decision
title: 모델 선택은 Envoy 계열 + ext_proc로 설계하고 agentgateway는 대안으로 둔다
description: ext_proc 원리를 보려고 agentgateway 대신 Envoy 데이터 플레인을 기본안으로 정했다. kgateway 대 Envoy Gateway는 미결정이다.
tags: [kgateway, agentgateway, semantic-router, ext_proc]
generated: { by: claude-code/claude-opus-5-5, at: 2026-11-30T00:00:00Z }
sources:
  - id: kgw-22-notes
    resource: https://kgateway.dev/docs/envoy/2.2.x/reference/release-notes/
    title: kgateway v2.2 release notes
  - id: agw-vsr
    resource: https://agentgateway.dev/docs/kubernetes/latest/integrations/llm/routing/vllm-semantic-router/
    title: agentgateway vLLM Semantic Router integration
---

# 모델 선택은 Envoy 계열 + ext_proc로 설계한다

## 결정

Semantic Router는 kgateway Envoy proxy에 `GatewayExtension`(ExtProc)과 `TrafficPolicy`로 붙이는 구성을 기본안으로 둔다. Envoy 쪽 연동이 동작하지 않으면 agentgateway로 바꾼다. 이 결정은 Envoy 계열 대 agentgateway만 정한다. kgateway와 Envoy Gateway 중 무엇을 쓸지는 아직 정하지 않았고, 문서의 kgateway는 가정이다.

## 이유

kgateway v2.2는 Envoy 경로의 AI 정책과 `spec.kube.aiExtension`을 제거했고 AI 기능은 agentgateway로 옮겼다[^kgw-22-notes]. agentgateway에는 Semantic Router 공식 연동 문서가 있어 구현은 더 쉬울 수 있다[^agw-vsr]. 그래도 이 핸즈온의 목적은 Envoy ext_proc가 본문을 외부 서버에 넘기고 route cache를 다시 계산하는 원리를 보는 것이라 Envoy를 기본안으로 골랐다. Semantic Router가 받는 gRPC 요청은 Envoy 기반 게이트웨이끼리 같으므로, 여기서 얻은 이해는 Envoy Gateway에도 그대로 쓸 수 있다.

설계 단계의 결정이라 구현 중 ext_proc 연동이 kgateway에서 제약이 있으면 이 concept를 고친다.

이 목적은 kgateway와 Envoy Gateway를 가르지 못한다. 두 구현 모두 Envoy ext_proc를 각자의 CRD(`GatewayExtension`, `EnvoyExtensionPolicy`)로 노출하기 때문이다. 둘 사이의 선택은 구현 세션에서 Day-2 기준(업그레이드 빈도, CRD 변경 이력)으로 정한다.
