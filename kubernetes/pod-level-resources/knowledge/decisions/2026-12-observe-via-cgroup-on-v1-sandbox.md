---
type: Decision
title: Pod-level resources의 효과는 kubectl이 아니라 node의 cgroup 값으로 비교하고, 실측은 cgroup v1 sandbox에서 했다
description: 관측 지표를 cgroup으로 정한 이유와, 문서의 출력이 나온 실측 환경이 표준 kind 환경과 다른 점
tags: [kubernetes, pod-level-resources, in-place-resize, cgroup, kind]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-17T01:30:00Z }
sources:
  - id: script
    resource: ../../scripts/pod-cgroup.sh
    title: cgroup v1과 v2를 같은 단위로 출력하는 관측 스크립트
  - id: troubleshooting
    resource: ../../docs/troubleshooting.md
    title: 실측 환경을 만들며 겪은 문제와 해결방법
---

## 결정

- 시나리오 2와 3의 비교 지표는 `scripts/pod-cgroup.sh`가 읽는 Pod·container cgroup의 CPU quota, memory limit, 구간 CPU 사용량, `nr_throttled` 증가분이다[^script].
- resize의 완료 여부는 `spec.resources`, `status.resources`, `status.allocatedResources`, container ID를 나란히 놓아 판정한다.
- 문서의 출력은 CPU 4 core, cgroup v1 호스트의 kind v0.33.0, Kubernetes v1.38.0에서 얻었다. node 이미지는 v1.37.0 이미지에 v1.38.0 binary와 이미지를 얹어 만들었고, `failCgroupV1: false`와 음수 `oom_score_adj`를 0으로 바꾸는 runc wrapper를 썼다[^troubleshooting].
- setup 문서는 독자에게 `kind build node-image --type release v1.38.0`을 안내한다.

## 이유

- `kubectl describe node`에서는 합계가 같은 두 Pod가 같은 크기로 보인다. 차이는 container cgroup에만 있어서 API로는 비교할 수 없다.
- `kubectl top`은 metrics-server가 필요하고 throttling 횟수를 주지 않는다. throttling이 container cgroup에서 Pod cgroup으로 옮겨 가는 것이 이 기능의 핵심 관측이다.
- cgroup v1과 v2는 파일 이름과 단위가 달라, 스크립트가 core와 Mi로 바꿔 출력해야 독자의 v2 환경과 문서의 v1 출력을 그대로 비교할 수 있다.
- 실측 세션의 컨테이너는 cgroup v1이고 `CAP_SYS_RESOURCE`가 없으며 proxy가 loopback에 있어 `kind build node-image`가 끝나지 않았다. 그래서 `kind build` 명령 자체는 이 workspace에서 끝까지 검증되지 않았다. cgroup v2 환경에서 다시 실행하면 `CPU_WEIGHT` 칸과 resize 후 container `shares=2` 관측이 달라질 수 있으므로 그때 문서의 해당 문장을 고친다.
- Deferred 실습의 요청값 3 core는 node allocatable 4 core에 맞춘 값이다. node 크기가 다르면 allocatable에서 1을 뺀 값을 쓰도록 문서에 적었다.
