# Decisions

## 목록

* [revision과 circuit breaker는 콘솔이 소유하고 Terraform은 ignore_changes한다](2026-10-console-owned-circuit-breaker.md) - 콘솔 변경과 ECS 가중치 변경을 apply가 되돌리지 않게 하고, 임계치는 CLI로 바꾼다.
