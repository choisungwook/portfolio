# SSM Change Calendar로 변경 금지 시간과 사전 scaling 자동화

AWS Systems Manager Change Calendar에 피크 이벤트를 등록하고, 캘린더 상태가 바뀔 때 Lambda, CodeBuild, SSM Automation을 실행합니다. 같은 이벤트로 EKS의 HPA `minReplicas`와 Deployment `replicas`를 미리 늘리고, Argo CD의 auto sync 설정에 따라 그 변경이 유지되는지 확인합니다.

## 결론 먼저

- Change Calendar는 `ChangeCalendar` 타입의 SSM document이고 본문은 iCalendar 텍스트입니다. 등록은 `CreateDocument`, 이벤트 추가는 `UpdateDocument`로 합니다.
- 캘린더 상태가 바뀌면 EventBridge로 `Calendar State Change` 이벤트가 나옵니다. 전달은 best-effort이고 최대 15분의 오차를 허용하므로, 이벤트만 믿지 않고 `GetCalendarState`를 주기적으로 조회해 보정합니다.
- 이벤트는 상태 전환 시점에 나오고 사전 알림 기능은 없습니다. 사전 scaling은 캘린더 이벤트의 시작 시각을 실제 피크보다 앞당겨 등록하는 방식으로 합니다.
- EKS가 이벤트를 직접 받는 기능은 없습니다. EventBridge 대상(Lambda 등)이 EKS access entry로 인증해 Kubernetes API를 호출합니다.
- Argo CD가 관리하는 리소스를 직접 patch했을 때의 결과는 sync 정책에 따라 갈립니다. 자세한 분류는 [시나리오 6](docs/6-argocd-sync-cases.md)에 있습니다.

## 순서

| | 문서 |
| --- | --- |
| 준비 | [setup](docs/setup.md) |
| 1 | [기능 지도](docs/1-feature-map.md) |
| 2 | [Change Calendar 정의와 등록](docs/2-calendar-definition.md) |
| 3 | [Calendar State Change 이벤트 관측](docs/3-state-change-event.md) |
| 4 | [이벤트로 Lambda, CodeBuild, SSM Automation 실행](docs/4-event-automation.md) |
| 5 | [EKS 사전 scaling](docs/5-eks-prescaling.md) |
| 6 | [Argo CD sync 정책별 동작](docs/6-argocd-sync-cases.md) |
| 문제 해결 | [troubleshooting](docs/troubleshooting.md) |

## 저장소 구성

| 경로 | 역할 |
| --- | --- |
| `terraform/` | EventBridge rule, Lambda, CodeBuild, SSM Automation runbook, EKS |
| `terraform/lambda/prescale.py` | 캘린더 상태를 조회해 HPA와 Deployment를 patch하는 Lambda |
| `terraform/buildspec.yml` | 이벤트 대상이자 캘린더 gate인 CodeBuild buildspec |
| `manifests/` | Lambda용 RBAC과 Argo CD Application. [인덱스](manifests/README.md) |
| `examples/` | 캘린더 iCalendar 본문 |
| `knowledge/` | 설계 결정. 고치기 전에 [index](knowledge/index.md) |
