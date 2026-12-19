---
type: Decision
title: Argo CD Application의 source는 Git이 아니라 공개 Helm chart와 inline values다
description: push 권한 없이 재현할 수 있도록 podinfo chart와 valuesObject를 목표 상태로 쓴다
tags: [argocd, gitops, handson]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-19T03:20:00Z }
---

# Argo CD Application의 source는 공개 Helm chart와 inline values다

## 결정

`manifests/argocd-apps`의 Application은 `https://stefanprodan.github.io/podinfo`의 chart 7.0.0을 source로 쓰고, replica 수와 HPA 설정은 `helm.valuesObject`에 둔다. 문서에서 "Git의 목표 상태"는 이 values를 가리킨다.

## 이유

- Git 저장소를 source로 쓰면 독자가 fork와 push 권한을 준비해야 하고, 작업 branch를 push하기 전에는 실습을 검증할 수 없다.
- selfHeal, manual, `ignoreDifferences`의 동작은 source 종류와 무관하게 같다. 실험 대상은 drift 처리다.
- podinfo chart는 `hpa.enabled=true`일 때 Deployment에서 `replicas`를 빼고 `replicaCount`를 HPA의 `minReplicas`로 쓴다. HPA가 있는 경우와 없는 경우를 values 한 줄로 나눌 수 있다.
- Git commit으로 replica를 바꾸는 방식은 이 구성으로 실습할 수 없어 [시나리오 6](../../docs/6-argocd-sync-cases.md)의 비교 표에만 남겼다.
