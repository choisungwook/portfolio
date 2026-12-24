---
okf_version: "0.3"
---

# Knowledge

ECS Service Auto Scaling 핸즈온의 결정 이유.

- [desired-count 예제를 복사해 새 workspace로 만들고 desired_count는 ignore_changes한다](decisions/2026-10-separate-workspace-ignore-changes.md)
- [기본 지표는 ALBRequestCountPerTarget, CPU는 ECS Exec 시나리오로 따로 둔다](decisions/2026-10-request-count-metric.md)
- [scaling 알림은 alarm 상태 변화와 scaled-to-max 두 EventBridge rule로 SNS에 보낸다](decisions/2026-10-scaling-alert-eventbridge.md)

## 디렉터리

- [decisions/](decisions/index.md) - 작업 중 내린 의사결정과 그 이유 (ADR)
