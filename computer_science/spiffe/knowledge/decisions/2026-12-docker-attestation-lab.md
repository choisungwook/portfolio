---
type: Decision
title: Kubernetes 대신 Docker Compose와 Docker workload attestor로 실습한다
description: 설치 부담 없이 attestation 원리와 그 한계를 함께 보이려고 Docker label을 selector로 썼다.
tags: [spiffe, spire, docker, attestation]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-02T00:30:00Z }
---

# Kubernetes 대신 Docker Compose와 Docker workload attestor로 실습한다

## 결정

SPIRE Server 2개와 Agent 2개를 Docker Compose로 띄우고, node attestation은 join token, workload attestation은 Docker label(`docker:label:app:<이름>`)로 한다. X.509-SVID TTL은 entry마다 60초로 줄인다.

## 이유

- kind 같은 클러스터 없이 Docker Desktop 하나로 재현된다. Docker Desktop 29.9.3(cgroup v2)에서 `pid: host`와 Docker socket만으로 attestor가 컨테이너를 찾았다.
- label은 약한 selector라서, 같은 환경으로 [7번 시나리오](../../docs/7-limits.md)의 위조 실험까지 할 수 있다. 운영 권장 구성(Kubernetes `k8s` attestor)은 문서에서 비교로만 다룬다.
- TTL 60초로 교체(약 30초 간격), 만료, 서버 장애의 영향을 몇 분 안에 관찰한다. 운영 기본값(1시간)으로는 실습 시간 안에 볼 수 없다.

## 다시 정해야 하는 경우

Kubernetes attestation 자체를 실습하려면 kind 클러스터와 SPIRE Helm chart로 별도 시나리오를 만든다. 이 결정의 Compose 구성은 그대로 둔다.
