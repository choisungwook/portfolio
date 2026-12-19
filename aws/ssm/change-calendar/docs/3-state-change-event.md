# 시나리오 3. Calendar State Change 이벤트 관측

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 캘린더 상태가 바뀔 때 Systems Manager가 EventBridge로 내보내는 이벤트의 내용과 전달 시각을 확인 |
| 쓰는 도구 | EventBridge rule `change-calendar-state-change`, CloudWatch Logs `/aws/events/change-calendar` |
| 입력 | [시나리오 2](2-calendar-definition.md)에서 등록한 `ticket-open-prescale` 이벤트 |
| 작업 | 1 rule의 event pattern 확인 → 2 CLOSED 전환 이벤트 확인 → 3 OPEN 전환 이벤트 확인 |
| 달성할 것 | 이벤트에 담긴 필드와 전환 시각 대비 지연을 실측하고, 사전 scaling에 필요한 lead time을 정합니다 |

## 이벤트는 "이벤트가 시작됐다"가 아니라 "상태가 바뀌었다"를 알린다

캘린더 상태가 OPEN에서 CLOSED로, 또는 그 반대로 바뀌면 Systems Manager는 `source`가 `aws.ssm`이고 `detail-type`이 `Calendar State Change`인 이벤트를 계정의 default event bus로 보냅니다. 별도 설정은 필요 없고, 받으려는 쪽이 EventBridge rule을 만들면 됩니다.

이 이벤트가 알리는 단위는 캘린더 이벤트(VEVENT)가 아니라 상태 전환입니다. 겹치는 캘린더 이벤트 두 개가 있으면 상태는 한 번만 CLOSED로 바뀌므로 EventBridge 이벤트도 한 번만 나옵니다. 상태를 바꾸지 않는 Advisory 이벤트는 EventBridge 이벤트를 만들지 않습니다[1].

사전 알림 기능은 없습니다. 이벤트는 전환 시점에 나오고, "피크 30분 전"을 알리는 옵션은 캘린더에 없습니다. 미리 움직여야 하는 자동화는 캘린더 이벤트의 시작 시각 자체를 앞당겨 등록합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| `detail.state` | 전환된 뒤의 상태 | `CLOSED`, `OPEN` |
| `detail.atTime` | 캘린더에 정의된 전환 시각 | `2026-12-19T03:00:00Z` |
| `time` | EventBridge 이벤트가 만들어진 시각 | `2026-12-19T03:00:26Z` |
| `detail.nextTransitionTime` | 다음 전환 시각 | `2026-12-19T03:12:00Z` |
| `detail.event` | 전환을 일으킨 캘린더 이벤트의 `SUMMARY` | `ticket-open-prescale` |
| scheduling tolerance | 공식 문서가 밝힌 전달 오차. 최대 15분 | 실측은 0~26초 |

## 전달 시각을 직접 재야 하는 이유

공식 문서는 이 이벤트를 best-effort로 전달하고 최대 15분의 scheduling tolerance가 있다고 밝힙니다[1]. 사전 scaling은 "언제까지 Pod가 떠 있어야 하는가"가 요구사항이므로, 이벤트가 얼마나 늦을 수 있는지를 모르면 캘린더 이벤트를 얼마나 앞당겨 등록할지 정할 수 없습니다. 실측값과 문서의 상한을 함께 알아야 lead time을 계산할 수 있습니다.

## 전환을 알아내는 방법 비교

| 방법 | 전환을 아는 시점 | 놓칠 수 있는가 | 비용 |
| --- | --- | --- | --- |
| `Calendar State Change` 이벤트 | 전환 직후(실측 0~26초, 문서상 최대 15분) | best-effort라 가능 | 전환당 이벤트 1건 |
| `GetCalendarState` 주기 조회 | 조회 주기 이내 | 놓치지 않음 | 주기마다 API 호출 1건(초당 10건 quota[1]) |
| 둘을 함께 사용 | 평소에는 이벤트, 늦으면 다음 조회 | 놓치지 않음 | 둘의 합 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| Change Calendar | 상태 전환 시 default event bus로 이벤트를 보냅니다 |
| EventBridge rule `change-calendar-state-change` | `peak-event-calendar`의 전환 이벤트만 골라 대상 네 곳으로 보냅니다 |
| CloudWatch Logs `/aws/events/change-calendar` | 이벤트 원문을 그대로 저장하는 관측용 대상입니다 |

## 흐름

캘린더의 상태 전환이 EventBridge rule을 거쳐 log group에 원문으로 남는 흐름입니다.

```mermaid
sequenceDiagram
  participant Cal as Change Calendar
  participant EB as EventBridge
  participant Log as CloudWatch Logs
  Note over Cal: 03:00:00Z 이벤트 시작, 상태 CLOSED
  Cal->>EB: Calendar State Change (time 03:00:26Z)
  EB->>Log: 이벤트 원문 저장
  Note over Cal: 03:12:00Z 이벤트 종료, 상태 OPEN
  Cal->>EB: Calendar State Change (time 03:12:01Z)
  EB->>Log: 이벤트 원문 저장
```

## 실습

명령은 저장소 루트에서 시작합니다.

### 1. rule의 event pattern 확인

Terraform이 만든 rule([eventbridge.tf](../terraform/eventbridge.tf))이 어떤 이벤트를 고르는지 조회합니다.

```bash
cd aws/ssm/change-calendar
export AWS_REGION=ap-northeast-2
aws events describe-rule --name change-calendar-state-change --query EventPattern --output text | python3 -m json.tool
```

```text
{
    "detail-type": [
        "Calendar State Change"
    ],
    "resources": [
        "arn:aws:ssm:ap-northeast-2:<계정 ID>:document/peak-event-calendar"
    ],
    "source": [
        "aws.ssm"
    ]
}
```

`resources`에 캘린더 문서 ARN을 넣어 이 캘린더의 전환만 받습니다. 이 조건을 빼면 계정의 모든 캘린더 전환이 같은 대상을 실행합니다. 특정 방향의 전환만 받으려면 `detail.state` 조건을 더합니다.

### 2. CLOSED 전환 이벤트 원문 확인

시나리오 2에서 등록한 이벤트의 시작 시각이 지나면 log group에 이벤트가 쌓입니다. `time`과 `detail.atTime`의 차이가 전달 지연입니다.

```bash
aws logs tail /aws/events/change-calendar --since 20m --format json
```

```text
2026-12-19T03:00:26+00:00 70fbf39c-7f23-3e1e-b5e1-7c5c58f81032
{
    "version": "0",
    "id": "7e136801-ea90-c4e8-91b1-e8ab6b2587fb",
    "detail-type": "Calendar State Change",
    "source": "aws.ssm",
    "account": "<계정 ID>",
    "time": "2026-12-19T03:00:26Z",
    "region": "ap-northeast-2",
    "resources": [
        "arn:aws:ssm:ap-northeast-2:<계정 ID>:document/peak-event-calendar"
    ],
    "detail": {
        "state": "CLOSED",
        "atTime": "2026-12-19T03:00:00Z",
        "nextTransitionTime": "2026-12-19T03:12:00Z",
        "event": "ticket-open-prescale"
    }
}
```

캘린더 이벤트는 03:00:00Z에 시작했고 EventBridge 이벤트는 26초 뒤인 03:00:26Z에 만들어졌습니다. `id`와 시각은 실행마다 달라집니다.

`detail.event`에 캘린더 이벤트의 `SUMMARY`인 `ticket-open-prescale`이 들어 있습니다. 공식 문서의 예시 이벤트[2]에는 `state`, `atTime`, `nextTransitionTime`만 있고 이 필드가 없습니다. 실제 이벤트에는 있으므로 이벤트 이름으로 분기할 수 있지만, 문서에 없는 필드이므로 이 값에 의존하는 로직은 필드가 없을 때의 동작도 정해 두어야 합니다.

### 3. OPEN 전환 이벤트 원문 확인

이벤트 종료 시각이 지난 뒤 같은 명령으로 두 번째 이벤트를 봅니다.

```bash
aws logs tail /aws/events/change-calendar --since 10m --format json
```

```text
2026-12-19T03:12:01+00:00 cc13ee7b-1beb-3deb-92f4-a0d851320c24
{
    "version": "0",
    "id": "4ec3c95c-46de-508f-8019-5b1cb92c1de3",
    "detail-type": "Calendar State Change",
    "source": "aws.ssm",
    "account": "<계정 ID>",
    "time": "2026-12-19T03:12:01Z",
    "region": "ap-northeast-2",
    "resources": [
        "arn:aws:ssm:ap-northeast-2:<계정 ID>:document/peak-event-calendar"
    ],
    "detail": {
        "state": "OPEN",
        "atTime": "2026-12-19T03:12:00Z",
        "nextTransitionTime": "2026-12-25T10:30:00Z",
        "event": "ticket-open-prescale"
    }
}
```

OPEN 전환은 1초 뒤에 도착했습니다. `nextTransitionTime`은 다음 금요일 19:30(KST)인 `friday-night-sale`의 시작 시각을 가리킵니다. OPEN 전환의 `detail.event`도 방금 끝난 캘린더 이벤트의 이름입니다.

## 실측 결과 정리

| 전환 | 캘린더의 전환 시각(`atTime`) | 이벤트 생성 시각(`time`) | 지연 |
| --- | --- | --- | --- |
| OPEN → CLOSED | 03:00:00Z | 03:00:26Z | 26초 |
| CLOSED → OPEN | 03:12:00Z | 03:12:01Z | 1초 |
| OPEN → CLOSED | 03:34:00Z | 03:34:10Z | 10초 |
| CLOSED → OPEN | 03:46:00Z | 03:46:00Z | 1초 미만 |

아래 두 줄은 같은 캘린더에 이벤트를 한 번 더 등록해 얻은 값입니다. 네 번의 측정으로 분포를 말할 수는 없습니다. 지연은 전환마다 달랐고, 설계는 문서의 상한인 15분을 기준으로 잡아야 합니다.

## 부록. 실무에서 얻는 것

- 사전 scaling의 lead time은 `Pod가 준비되는 시간 + 이벤트 전달 상한 15분`으로 계산합니다. 피크가 20:00이고 Pod 준비에 5분이 걸리면 캘린더 이벤트의 시작은 19:40 이전이어야 합니다. 시나리오 5처럼 5분 주기 조회로 보정하면 상한을 15분 대신 조회 주기로 줄일 수 있습니다.
- 캘린더 이벤트를 시작이나 종료 15분 이내에 수정하면 EventBridge 이벤트가 중복되거나 빠질 수 있고, 캘린더 이벤트끼리 5분 이내로 붙어 있으면 전환 이벤트가 나오지 않을 수 있습니다[1]. 이 실습이 이벤트를 20분 뒤로 등록한 이유입니다.
- 다른 계정이 공유한 캘린더의 전환은 이벤트로 나오지 않습니다[1]. 조직 공용 캘린더를 공유받아 쓰는 계정은 주기 조회만 쓸 수 있습니다.
- rule의 대상이 실패해도 캘린더 쪽에는 흔적이 남지 않습니다. 대상별 실패는 `AWS/Events` namespace의 `FailedInvocations` 지표와 CloudTrail에서 찾습니다. [troubleshooting](troubleshooting.md)에 실제로 겪은 사례가 있습니다.

## 참고 문서

1. [AWS Systems Manager Change Calendar](https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-change-calendar.html)
2. [Amazon EventBridge event examples for Systems Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/monitoring-systems-manager-event-examples.html)
