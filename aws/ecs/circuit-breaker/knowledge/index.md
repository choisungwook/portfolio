---
okf_version: "0.3"
---

# Knowledge

ECS circuit breaker 핸즈온의 결정 이유.

- [revision과 circuit breaker는 콘솔이 소유하고 Terraform은 ignore_changes한다](decisions/2026-10-console-owned-circuit-breaker.md)
- [circuit breaker의 FAILED 선언은 임계치 도달 직후가 아니라 다음 태스크 실행 뒤에 온다](topics/circuit-breaker-detection-delay.md)

## 디렉터리

- [decisions/](decisions/index.md) - 작업 중 내린 의사결정과 그 이유 (ADR)
- [topics/](topics/index.md) - 핸즈온을 반복하며 얻은 도메인 통찰
