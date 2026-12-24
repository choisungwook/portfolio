# Decisions

## 목록

* [Pod-level resources의 효과는 kubectl이 아니라 node의 cgroup 값으로 비교하고, 실측은 cgroup v1 sandbox에서 했다](2026-12-observe-via-cgroup-on-v1-sandbox.md) - 관측 지표를 cgroup으로 정한 이유와 실측 환경이 표준 kind 환경과 다른 점.
