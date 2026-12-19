# 시나리오 1. 기능 지도

## 이 핸즈온의 최종 목표

티켓 오픈이나 정기 세일처럼 날짜가 정해진 피크가 있습니다. 운영자는 그 일정을 캘린더 한 곳에 등록하고, 나머지는 시스템이 처리하게 하려고 합니다. 피크 시간에는 배포가 막히고, 피크가 시작되기 전에 EKS의 Pod 수가 늘어나 있고, 피크가 끝나면 원래대로 돌아갑니다.

AWS Systems Manager Change Calendar는 이 가운데 "일정을 등록하는 한 곳"과 "지금 피크 시간인가를 답하는 API"를 제공합니다. 배포를 막거나 Pod를 늘리는 일은 Change Calendar가 하지 않습니다. 캘린더 상태를 조회하거나 상태 전환 이벤트를 받는 쪽이 합니다. 이 핸즈온은 그 경계를 따라 캘린더에서 시작해 EKS까지 한 단계씩 연결합니다.

## 전체 흐름

캘린더 상태가 두 경로(상태 전환 이벤트와 상태 조회)로 자동화에 전달되는 전체 구성입니다.

```mermaid
flowchart LR
  ops["운영자"] -->|"2. 캘린더와 이벤트 등록"| cal[("Change Calendar<br/>peak-event-calendar")]
  cal -->|"3. Calendar State Change"| eb["EventBridge rule"]
  eb -->|"4"| cb["CodeBuild"]
  eb -->|"4"| auto["SSM Automation"]
  eb -->|"4, 5"| fn["Lambda<br/>change-calendar-prescale"]
  sched["EventBridge schedule<br/>5분 주기"] -->|"5. 보정"| fn
  fn -->|"GetCalendarState"| cal
  cb -->|"4. gate 조회"| cal
  auto -->|"4. gate 조회"| cal
  fn -->|"5. patch"| k8s["EKS<br/>HPA minReplicas<br/>Deployment replicas"]
  argo["Argo CD"] -->|"6. sync 정책에 따라 유지 또는 원복"| k8s
```

## 기능과 시나리오

| 기능 | 쓰는 도구 | 시나리오 |
| --- | --- | --- |
| 캘린더와 이벤트 등록, 상태 조회 | 콘솔, `CreateDocument`, `UpdateDocument`, `GetCalendarState` | [2](2-calendar-definition.md) |
| 상태 전환 이벤트의 내용과 전달 시각 확인 | EventBridge rule, CloudWatch Logs | [3](3-state-change-event.md) |
| 이벤트로 작업 실행(push), 실행 전 상태 확인(gate) | Lambda, CodeBuild, SSM Automation | [4](4-event-automation.md) |
| 캘린더 상태에 맞춰 EKS replica 조정 | Lambda, EKS access entry, RBAC | [5](5-eks-prescaling.md) |
| GitOps가 관리하는 리소스에서 조정값 유지 | Argo CD `syncPolicy`, `ignoreDifferences` | [6](6-argocd-sync-cases.md) |

## 캘린더 상태를 쓰는 두 가지 방식

같은 캘린더를 자동화가 쓰는 방식은 둘로 나뉘고, 이 핸즈온의 모든 시나리오는 둘 중 하나입니다.

| 방식 | 동작 | 맞는 용도 | 이 핸즈온의 예 |
| --- | --- | --- | --- |
| push | 상태가 바뀌는 순간 EventBridge가 대상을 실행합니다 | 전환 시점에 한 번 해야 하는 일 | 사전 scaling, 상태 기록 |
| gate | 작업이 실행되기 직전에 `GetCalendarState`를 조회해 CLOSED면 멈춥니다 | 사람이나 다른 일정이 시작하는 작업의 차단 | 배포 파이프라인, 변경 runbook |

push는 놓칠 수 있고 gate는 놓치지 않습니다. 이벤트 전달이 best-effort이기 때문입니다. 그래서 시나리오 5의 Lambda는 이벤트를 받아 실행되더라도 이벤트 본문을 믿지 않고 `GetCalendarState`를 다시 조회하며, 5분 주기 schedule로 같은 조회를 반복합니다.

## EKS가 캘린더 이벤트를 받는 방법

EKS에는 EventBridge 이벤트를 직접 받는 기능이 없습니다. EventBridge의 대상 목록에 Kubernetes API가 없고, 클러스터 안의 controller가 EventBridge를 구독하는 표준 방법도 없습니다. 캘린더 상태를 클러스터에 전달하는 구성은 아래 셋 가운데 하나가 됩니다.

| 구성 | 전달 경로 | 클러스터 밖 구성 요소 | 고려사항 |
| --- | --- | --- | --- |
| 밖에서 밀어 넣기 | EventBridge → Lambda 또는 CodeBuild → Kubernetes API | Lambda, access entry, RBAC | 이 핸즈온이 쓰는 방식입니다. API endpoint에 Lambda가 닿을 수 있어야 합니다 |
| 안에서 당겨 오기 | 클러스터 안의 CronJob이 `GetCalendarState`를 조회해 patch | Pod Identity 권한 | endpoint가 private이어도 동작합니다. 전환 반영이 조회 주기만큼 늦습니다 |
| queue를 거치기 | EventBridge → SQS → 클러스터 안의 consumer | SQS | 이벤트를 놓치지 않고 쌓아 둘 수 있지만 consumer를 직접 만들어야 합니다 |

KEDA의 cron scaler는 일정 기반 scaling을 클러스터 안에서 해결하지만 일정이 ScaledObject마다 흩어집니다. 일정을 한 곳에 두고 배포 차단과 scaling이 같은 기준을 쓰게 하려는 것이 캘린더를 쓰는 이유입니다.

## 읽는 순서

시나리오 2에서 캘린더를 만들고 시나리오 3에서 그 캘린더가 내보내는 이벤트를 원문으로 확인합니다. 시나리오 4는 이벤트에 대상 세 가지를 연결하고 gate 방식과 비교합니다. 시나리오 5와 6은 EKS로 넘어가, patch가 적용되는 경로와 Argo CD가 그 값을 다루는 방식을 봅니다. 환경은 [setup](setup.md)에서 한 번에 만듭니다.
