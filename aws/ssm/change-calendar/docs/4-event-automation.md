# 시나리오 4. 이벤트로 Lambda, CodeBuild, SSM Automation 실행

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 캘린더 상태 전환으로 작업을 실행(push)하고, 작업이 실행 전에 캘린더 상태를 확인(gate) |
| 쓰는 도구 | EventBridge target, Lambda, CodeBuild, SSM Automation runbook |
| 입력 | [시나리오 3](3-state-change-event.md)의 `Calendar State Change` 이벤트 |
| 작업 | 1 target 구성 확인 → 2 Lambda → 3 CodeBuild push → 4 CodeBuild gate → 5 Automation push → 6 Automation gate |
| 달성할 것 | 대상마다 이벤트의 `state`를 넘기는 방법과 필요한 권한이 다르다는 점, gate가 CLOSED에서 작업을 멈추는 것을 확인합니다 |

## 대상마다 이벤트를 받는 형식이 다르다

EventBridge rule 하나에 대상을 여러 개 붙일 수 있지만, 대상이 받는 입력의 형식은 서비스마다 다릅니다. Lambda는 이벤트 JSON을 그대로 받습니다. CodeBuild는 rule이 보내는 JSON을 `StartBuild` API의 파라미터로 해석하고, SSM Automation은 runbook 파라미터로 해석합니다. 그래서 CodeBuild와 Automation에는 이벤트의 `detail.state`를 꺼내 각자의 형식으로 바꿔 주는 input transformer가 필요합니다.

권한을 주는 방향도 다릅니다. Lambda는 함수 쪽 resource policy가 EventBridge의 호출을 허용합니다. CodeBuild와 Automation은 EventBridge가 IAM role을 assume해서 API를 호출하므로 role이 필요합니다.

push와 gate는 서로를 대체하지 않습니다. push는 전환 시점에 한 번 실행되고, gate는 전환과 무관하게 작업이 시작될 때마다 확인합니다. 피크 중에 사람이 시작한 배포를 막는 것은 gate만 할 수 있습니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| target | rule이 이벤트를 보내는 대상 | log group, Lambda, CodeBuild, Automation |
| input transformer | 이벤트에서 값을 뽑아 대상이 받는 JSON으로 다시 조립하는 설정 | `<state>`를 `environmentVariablesOverride`에 넣음 |
| push | 상태 전환 이벤트가 작업을 시작합니다 | `TRIGGER_STATE=CLOSED`로 시작한 빌드 |
| gate | 작업이 `GetCalendarState`를 조회해 CLOSED면 멈춥니다 | buildspec의 조건문, `aws:assertAwsResourceProperty` |
| `AutomationAssumeRole` | runbook이 API를 호출할 때 쓰는 role | `change-calendar-automation` |

## 캘린더를 자동화에 연결하지 않으면 생기는 일

캘린더만 등록해 두면 콘솔에 일정이 보일 뿐 아무 작업도 달라지지 않습니다. 금요일 저녁 세일 중에 예약된 배포가 그대로 나가고, 운영자는 피크 직전에 손으로 준비 작업을 실행합니다. 캘린더가 의미를 가지려면 실행되는 쪽이 캘린더를 조회하거나 캘린더의 전환을 받아야 합니다.

## 대상별 비교

| 항목 | Lambda | CodeBuild | SSM Automation |
| --- | --- | --- | --- |
| 이벤트를 받는 형식 | 이벤트 JSON 그대로 | `StartBuild` 파라미터 | runbook 파라미터(문자열 배열) |
| input transformer | 필요 없음 | 필요 | 필요 |
| EventBridge에 주는 권한 | 함수의 resource policy | role에 `codebuild:StartBuild` | role에 `ssm:StartAutomationExecution`, `iam:PassRole` |
| 이벤트 생성부터 실행까지(실측) | 1~10초 | 5~7초 | 1초 이내 |
| gate 구현 | 코드에서 `GetCalendarState` 호출 | buildspec에서 CLI 호출 | `aws:assertAwsResourceProperty` 단계 |
| 맞는 작업 | API 호출 몇 번으로 끝나는 조정 | `kubectl`, 빌드 도구 등 CLI가 필요한 작업 | AWS API를 순서대로 호출하는 운영 절차 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| rule `change-calendar-state-change` | 전환 이벤트를 대상 네 곳으로 보냅니다([eventbridge.tf](../terraform/eventbridge.tf)) |
| role `change-calendar-events-invoke` | EventBridge가 CodeBuild와 Automation을 시작할 때 assume합니다 |
| CodeBuild `change-calendar-job` | 이벤트로 시작하면 준비 작업을, 수동으로 시작하면 gate를 실행합니다([buildspec.yml](../terraform/buildspec.yml)) |
| runbook `change-calendar-state-recorder` | 전달받은 상태를 Parameter Store에 기록합니다([ssm_automation.tf](../terraform/ssm_automation.tf)) |
| runbook `change-calendar-gated-change` | 캘린더가 OPEN일 때만 변경 단계로 넘어갑니다 |

## 흐름

위쪽은 전환 이벤트가 대상을 실행하는 push 경로이고, 아래쪽은 사람이 시작한 작업이 캘린더를 조회하는 gate 경로입니다.

```mermaid
flowchart LR
  cal[("Change Calendar")] -->|"Calendar State Change"| rule["EventBridge rule"]
  rule -->|"이벤트 원문"| fn["Lambda"]
  rule -->|"TRIGGER_STATE"| cb["CodeBuild"]
  rule -->|"CalendarState"| rec["runbook<br/>state-recorder"]
  rec --> ps[("Parameter Store")]
  user["사람 또는 예약 작업"] -->|"StartBuild"| cb2["CodeBuild gate"]
  user -->|"StartAutomationExecution"| gated["runbook<br/>gated-change"]
  cb2 -->|"GetCalendarState"| cal
  gated -->|"GetCalendarState"| cal
```

## 대상 구성 확인

명령은 저장소 루트에서 시작합니다.

### 1. rule에 연결된 target과 input transformer 확인

대상 네 개의 ARN과, 이벤트를 바꿔서 넘기는 대상의 template을 조회합니다.

```bash
cd aws/ssm/change-calendar
export AWS_REGION=ap-northeast-2
aws events list-targets-by-rule --rule change-calendar-state-change \
  --query 'Targets[].{Id:Id,Arn:Arn,Template:InputTransformer.InputTemplate}'
```

```text
[
    {
        "Id": "codebuild",
        "Arn": "arn:aws:codebuild:ap-northeast-2:<계정 ID>:project/change-calendar-job",
        "Template": "{\"environmentVariablesOverride\":[{\"name\":\"TRIGGER_STATE\",\"type\":\"PLAINTEXT\",\"value\":<state>}]}"
    },
    {
        "Id": "prescale-lambda",
        "Arn": "arn:aws:lambda:ap-northeast-2:<계정 ID>:function:change-calendar-prescale",
        "Template": null
    },
    {
        "Id": "raw-event-log",
        "Arn": "arn:aws:logs:ap-northeast-2:<계정 ID>:log-group:/aws/events/change-calendar",
        "Template": null
    },
    {
        "Id": "ssm-automation",
        "Arn": "arn:aws:ssm:ap-northeast-2:<계정 ID>:automation-definition/change-calendar-state-recorder:$DEFAULT",
        "Template": "{\"CalendarState\":[<state>],\"AutomationAssumeRole\":[\"arn:aws:iam::<계정 ID>:role/change-calendar-automation\"]}"
    }
]
```

`<state>`는 이벤트의 `$.detail.state` 값으로 치환되는 자리입니다. CodeBuild의 template은 `StartBuild`의 `environmentVariablesOverride` 형식이고, Automation의 template은 파라미터 이름마다 값을 배열로 감싼 형식입니다. Automation target의 ARN은 runbook 이름 뒤에 버전(`$DEFAULT`)을 붙인 `automation-definition` 형식을 씁니다.

## Lambda 예제

### 2. 전환 이벤트로 실행된 Lambda의 로그 확인

Lambda는 이벤트 원문을 그대로 받으므로 `detail.state`를 직접 읽을 수 있습니다. 이 실습의 함수는 그 값을 `eventState`로 기록합니다. 함수가 하는 일은 [시나리오 5](5-eks-prescaling.md)에서 다루고, 여기에서는 전환 두 번에 함수가 한 번씩 실행되었는지만 확인합니다.

```bash
aws logs tail /aws/lambda/change-calendar-prescale --since 20m --format short | grep '"eventState": "' | cut -c1-100
```

```text
2026-12-19T03:00:28 {"eventState": "CLOSED", "calendarState": "CLOSED", "appliedState": "CLOSED", "appli
2026-12-19T03:12:02 {"eventState": "OPEN", "calendarState": "OPEN", "appliedState": "OPEN", "applied": [{"
```

이벤트의 `time`이 03:00:26Z와 03:12:01Z였으므로 함수는 이벤트가 만들어진 뒤 1~2초 안에 실행되었습니다. 뒤의 전환에서는 10초가 걸린 경우도 있었습니다.

## CodeBuild 예제

### 3. 전환 이벤트로 시작된 빌드 확인

input transformer가 넣은 `TRIGGER_STATE`가 빌드에 전달되었는지 확인합니다. 빌드 목록의 `initiator`가 시작한 주체를 알려 줍니다.

```bash
aws codebuild batch-get-builds \
  --ids "$(aws codebuild list-builds-for-project --project-name change-calendar-job --query 'ids[0]' --output text)" \
  --query 'builds[].{Start:startTime,Status:buildStatus,Initiator:initiator}'
aws logs tail /aws/codebuild/change-calendar-job --since 3m --format short | grep -E "^\S+ (캘린더|CLOSED)"
```

```text
[
    {
        "Start": "2026-12-19T12:34:10.528000+09:00",
        "Status": "SUCCEEDED",
        "Initiator": "rule/change-calendar-state-change"
    }
]
2026-12-19T03:34:15 캘린더 이벤트로 시작: state=CLOSED
2026-12-19T03:34:15 CLOSED면 이벤트 준비 작업, OPEN이면 원복 작업을 여기에서 실행한다
```

`Initiator`가 rule 이름이고 로그에 `state=CLOSED`가 찍혔습니다. 03:34:00Z 전환의 이벤트가 03:34:10Z에 만들어졌고 빌드의 명령은 5초 뒤에 실행되었습니다. `startTime`은 CLI가 로컬 시간대로 표시하므로 KST입니다. 이 출력은 두 번째로 등록한 캘린더 이벤트(03:34Z~03:46Z)의 것입니다. 첫 전환의 빌드가 실패한 이유는 [troubleshooting](troubleshooting.md#이벤트로-시작한-codebuild-빌드가-gate에서-실패)에 있습니다.

### 4. 수동으로 시작한 빌드가 gate에서 멈추는지 확인

같은 프로젝트를 사람이 시작하면 `TRIGGER_STATE`가 비어 있어 buildspec이 `GetCalendarState`를 조회합니다. 캘린더가 CLOSED인 시간에 빌드를 시작하고 결과를 봅니다.

```bash
BUILD=$(aws codebuild start-build --project-name change-calendar-job --query build.id --output text)
sleep 50
aws codebuild batch-get-builds --ids "$BUILD" --query 'builds[0].{Status:buildStatus,Initiator:initiator}'
aws logs tail /aws/codebuild/change-calendar-job --since 1m --format short | grep -E "^\S+ (캘린더|수동)"
```

```text
{
    "Status": "FAILED",
    "Initiator": "<IAM 사용자 이름>"
}
2026-12-19T03:37:59 수동 시작, 캘린더 gate 확인 state=CLOSED
2026-12-19T03:37:59 캘린더가 CLOSED라 배포를 중단한다
```

빌드가 `FAILED`로 끝나 뒤의 배포 단계가 실행되지 않았습니다. 캘린더가 OPEN으로 돌아온 뒤 같은 명령을 다시 실행한 결과는 다음과 같습니다.

```text
{
    "Status": "SUCCEEDED",
    "Initiator": "<IAM 사용자 이름>"
}
2026-12-19T03:47:14 수동 시작, 캘린더 gate 확인 state=OPEN
2026-12-19T03:47:14 캘린더가 OPEN이라 배포 단계를 진행한다
```

gate는 빌드 role에 `ssm:GetCalendarState` 권한 하나만 더하면 됩니다. gate를 "실패"로 처리할지 "건너뜀"으로 처리할지는 파이프라인이 실패 알림을 어떻게 쓰는지에 따라 정합니다. 이 실습은 금지 시간의 배포 시도가 눈에 띄도록 실패로 처리했습니다.

## SSM Automation 예제

### 5. 전환 이벤트로 실행된 runbook 확인

`change-calendar-state-recorder`는 input transformer가 넘긴 `CalendarState`를 Parameter Store의 `/change-calendar/calendar-state`에 씁니다. 실행 이력과 기록된 값을 조회합니다.

```bash
aws ssm describe-automation-executions \
  --filters Key=DocumentNamePrefix,Values=change-calendar-state-recorder \
  --query 'AutomationExecutionMetadataList[0].{Start:ExecutionStartTime,End:ExecutionEndTime,Status:AutomationExecutionStatus,ExecutedBy:ExecutedBy}'
aws ssm get-parameter --name /change-calendar/calendar-state --query 'Parameter.{Name:Name,Value:Value,Version:Version}'
```

```text
{
    "Start": "2026-12-19T12:46:00.670000+09:00",
    "End": "2026-12-19T12:46:01.275000+09:00",
    "Status": "Success",
    "ExecutedBy": "arn:aws:sts::<계정 ID>:assumed-role/change-calendar-events-invoke/cdd7737533423b44af3c4f5e3ada79bd"
}
{
    "Name": "/change-calendar/calendar-state",
    "Value": "OPEN",
    "Version": 2
}
```

03:46:00Z의 OPEN 전환에서 runbook이 1초 안에 시작해 0.6초 만에 끝났고 parameter 값이 `OPEN`이 되었습니다. `ExecutedBy`가 EventBridge가 assume한 role입니다. `Version`은 독자의 환경에서 기록 횟수에 따라 달라집니다.

이 대상은 처음 세 번의 전환에서 실행되지 않았습니다. EventBridge의 role에 필요한 `ssm:StartAutomationExecution`의 리소스가 target ARN과 다른 형식이었기 때문이며, 원인과 수정 내용은 [troubleshooting](troubleshooting.md#eventbridge-대상인-ssm-automation이-실행되지-않음)에 있습니다.

### 6. gate runbook이 CLOSED에서 멈추는지 확인

`change-calendar-gated-change`의 첫 단계는 `aws:assertAwsResourceProperty`로 `GetCalendarState`를 호출해 `$.State`가 `OPEN`인지 검사합니다. 캘린더가 CLOSED인 시간에 runbook을 시작합니다.

```bash
ROLE=$(terraform -chdir=terraform output -raw automation_role_arn)
EXEC=$(aws ssm start-automation-execution --document-name change-calendar-gated-change \
  --parameters "AutomationAssumeRole=$ROLE" --query AutomationExecutionId --output text)
sleep 15
aws ssm get-automation-execution --automation-execution-id "$EXEC" \
  --query 'AutomationExecution.{Status:AutomationExecutionStatus,Failure:FailureMessage,Steps:StepExecutions[].{Step:StepName,Status:StepStatus}}'
```

```text
{
    "Status": "Failed",
    "Failure": "Step fails when it is Execute/Cancelling action. Property value 'CLOSED' from the API output is not in the desired values. Desired values: ['OPEN'].. Please refer to Automation Service Troubleshooting Guide for more diagnosis details.",
    "Steps": [
        {
            "Step": "CheckCalendarState",
            "Status": "Failed"
        },
        {
            "Step": "ApplyChange",
            "Status": "Pending"
        }
    ]
}
```

`CheckCalendarState`가 실패하고 `ApplyChange`는 `Pending`으로 남아 실행되지 않았습니다. 캘린더가 OPEN일 때 같은 명령을 실행하면 두 단계가 모두 `Success`가 되고 `/change-calendar/last-gated-change`에 실행 ID가 기록됩니다.

```text
{
    "Status": "Success",
    "Failure": null,
    "Steps": [
        {
            "Step": "CheckCalendarState",
            "Status": "Success"
        },
        {
            "Step": "ApplyChange",
            "Status": "Success"
        }
    ]
}
```

## 부록. 실무에서 얻는 것

- target이 실패해도 이벤트를 보낸 쪽에는 오류가 돌아오지 않습니다. 이 실습에서 Automation 대상은 세 번의 전환 동안 조용히 실패했고, 다른 세 대상이 정상이라 log group만 봐서는 알 수 없었습니다. 대상을 추가하면 실제 전환으로 한 번 실행해 보고, rule의 `FailedInvocations` 지표에 알람을 걸어 둡니다.
- 캘린더 전환은 한 번 시험하는 데 15분 이상이 걸립니다. 대상의 권한과 input transformer는 임의의 `source`를 받는 임시 rule에 같은 target을 붙이고 `aws events put-events`로 먼저 검증하면 수 초 만에 확인할 수 있습니다.
- push로 실행하는 작업은 멱등이어야 합니다. 캘린더 이벤트를 전환 직전에 수정하면 EventBridge 이벤트가 중복될 수 있기 때문입니다[1]. 이 실습의 runbook은 같은 값을 다시 쓰고, Lambda는 같은 값을 다시 patch합니다.
- Systems Manager의 State Manager association과 maintenance window도 캘린더를 gate로 쓸 수 있습니다[1]. EC2 패치처럼 Systems Manager가 직접 실행하는 작업은 runbook에 단계를 넣지 않고 그 설정을 쓰는 편이 간단합니다. 이 핸즈온은 EC2를 만들지 않아 다루지 않았습니다.

## 참고 문서

1. [AWS Systems Manager Change Calendar](https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-change-calendar.html)
2. [Adding Change Calendar dependencies to Automation runbooks](https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-change-calendar-automations.html)
3. [aws:assertAwsResourceProperty](https://docs.aws.amazon.com/systems-manager/latest/userguide/automation-action-assertAwsResourceProperty.html)
