---
type: Decision
title: 노드 수리 실습은 EKS 대신 kind와 Karpenter KWOK provider로 한다
description: v1.15 노드 수리 시나리오를 과금 없는 kind+KWOK로 재현하고, 20% 차단의 정상 수리와 차단을 모두 보려고 NodePool 노드를 6개로 맞춘 이유
tags: [karpenter, kwok, node-repair]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T00:00:00Z }
sources:
  - id: kwok-provider
    resource: https://github.com/kubernetes-sigs/karpenter/blob/v1.15.1/kwok/cloudprovider/cloudprovider.go
    title: Karpenter KWOK provider (RepairPolicies, Reboot)
  - id: disruption-doc
    resource: https://github.com/aws/karpenter-provider-aws/blob/v1.15.3/website/content/en/preview/concepts/disruption.md
    title: Karpenter preview disruption 문서
---

# 노드 수리 실습은 EKS 대신 kind와 Karpenter KWOK provider로 한다

## 결정

시나리오 2~4(voluntary 수리, 재부팅, Terminate-First)는 kind 클러스터에 Karpenter core의 KWOK provider를 빌드해 올려 실습한다. 수리 대상 NodePool은 노드를 6개로 맞춘다. DRA 시나리오만 EKS 기준으로 남긴다.

## 이유

- GPU 노드 condition(`AcceleratedHardwareReady`)을 실제로 만들려면 GPU 인스턴스와 Node Monitoring Agent가 필요하고, 재현할 때마다 비용이 든다. KWOK provider는 v1.15부터 `KWOKUnhealthy`(replace, toleration 30초)와 `KWOKRebootRequired`(reboot) 정책과 boot ID를 바꾸는 `Reboot` 구현을 제공해, 같은 disruption 경로를 몇 분 안에 탄다[^kwok-provider].
- KWOK는 `Ready=False`를 heartbeat로 되돌리므로 Ready condition으로는 수리를 재현할 수 없다. 전용 condition을 써야 한다.
- 수리는 condition을 보고하는 노드 수가 `ceil(노드 수 × 20%)`보다 많으면 멈춘다[^disruption-doc]. 6개면 임계값이 2라서 1~2개는 수리되고 3개부터 차단되어, 한 NodePool에서 두 동작을 모두 확인할 수 있다.
- KWOK chart의 `FEATURE_GATES` 템플릿에는 `TerminateFirstRepair`가 없어, 시나리오 4는 `kubectl set env`로 Deployment 환경 변수를 덮어쓴다.
