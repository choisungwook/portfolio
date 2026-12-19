# Troubleshooting

실습 중 실제로 겪은 문제입니다.

## EventBridge 대상인 SSM Automation이 실행되지 않음

**증상:**

캘린더 전환 이벤트가 log group에 남고 Lambda와 CodeBuild는 실행되었는데, `change-calendar-state-recorder` runbook의 실행 이력이 없습니다. rule의 `FailedInvocations` 지표가 전환마다 1씩 올라갑니다.

실패 횟수는 rule 단위 지표로만 보입니다.

```bash
aws cloudwatch get-metric-statistics --namespace AWS/Events --metric-name FailedInvocations \
  --dimensions Name=RuleName,Value=change-calendar-state-change \
  --start-time 2026-12-19T02:55:00Z --end-time 2026-12-19T03:10:00Z --period 300 --statistics Sum
```

원인은 CloudTrail의 `StartAutomationExecution` 이벤트에 있습니다.

```text
AccessDenied User: arn:aws:sts::<계정 ID>:assumed-role/change-calendar-events-invoke/... is not authorized to perform:
ssm:StartAutomationExecution on resource: arn:aws:ssm:ap-northeast-2:<계정 ID>:document/change-calendar-state-recorder
```

**원인:**

EventBridge target의 ARN은 `automation-definition/<이름>:$DEFAULT` 형식으로 쓰지만, EventBridge가 runbook을 시작할 때 IAM이 인가하는 리소스는 다릅니다. role 정책의 `Resource`에 `automation-definition/...`만 있어 거부되었습니다. `document/<이름>`을 추가한 뒤의 전환에서는 같은 오류가 리소스만 바뀌어 다시 나왔습니다.

```text
AccessDenied ... is not authorized to perform: ssm:StartAutomationExecution on resource:
arn:aws:ssm:ap-northeast-2:<계정 ID>:automation-execution/*
```

`ssm:StartAutomationExecution`은 `document/<이름>`과 `automation-execution/*` 두 리소스에 모두 허용되어야 합니다.

Terraform에서 `aws_ssm_document.<이름>.arn`을 넣어도 `document/...` ARN은 들어가지 않습니다. 이 attribute는 Automation 문서에 대해 `automation-definition/...` 형식을 돌려주기 때문입니다.

**해결:**

[eventbridge.tf](../terraform/eventbridge.tf)의 role 정책에 `document/<이름>` ARN과 `automation-execution/*` ARN을 문자열로 직접 조립해 넣습니다. 수정한 뒤의 전환에서 runbook이 실행되는 것은 [시나리오 4](4-event-automation.md)에서 확인합니다.

캘린더 전환은 한 번 시험하는 데 15분 이상이 걸립니다. 권한 문제를 빨리 좁히려면 임의의 `source`를 받는 임시 rule에 같은 target을 붙이고 `aws events put-events`로 이벤트를 넣습니다. `aws.` 로 시작하는 `source`는 `put-events`로 보낼 수 없으므로 원래 rule로는 이 방법을 쓸 수 없습니다.

## 이벤트로 시작한 CodeBuild 빌드가 gate에서 실패

**증상:**

CLOSED 전환 이벤트로 시작한 빌드가 "캘린더 이벤트로 시작"을 출력한 뒤, 수동 시작용 gate까지 실행해 `exit status 1`로 실패했습니다.

**원인:**

buildspec의 `commands` 항목은 각각 별도의 셸에서 실행됩니다. 첫 항목의 `exit 0`은 그 항목의 셸만 끝내고 빌드를 끝내지 않아, 다음 항목인 gate가 그대로 실행되었습니다.

**해결:**

이벤트 분기와 gate를 [buildspec.yml](../terraform/buildspec.yml)의 한 항목 안에서 `if`와 `else`로 나눕니다.

## operation 필드로 요청한 Argo CD sync가 namespace가 없어 실패

**증상:**

`manual-*` Application을 `{"operation":{"sync":{}}}`로 sync하면 `status.operationState`가 아래와 같이 실패합니다.

```text
Failed | one or more objects failed to apply, reason: namespaces "manual" not found
```

**원인:**

Application의 `spec.syncPolicy.syncOptions`에 `CreateNamespace=true`가 있어도, `operation` 필드에 직접 쓴 sync 요청은 그 옵션을 읽지 않습니다. `argocd app sync`나 UI는 요청을 만들 때 `syncPolicy`의 옵션을 복사해 넣지만, `kubectl patch`로 쓴 요청에는 그 과정이 없습니다.

**해결:**

요청에 옵션을 직접 넣습니다.

```bash
kubectl -n argocd patch application manual-hpa --type merge -p '{"operation":{"sync":{"syncOptions":["CreateNamespace=true"]}}}'
```

## kubectl apply로 Application을 되돌려도 automated 필드가 남음

**증상:**

`kubectl patch`로 `syncPolicy.automated`를 추가한 Application에 원래 manifest를 `kubectl apply`하면 `unchanged`가 출력되고 auto sync가 켜진 채로 남습니다.

**원인:**

client-side apply는 `last-applied-configuration`에 있던 필드만 삭제 대상으로 봅니다. `automated`는 patch로 추가되어 그 기록에 없으므로 지워지지 않습니다.

**해결:**

필드를 `null`로 patch합니다.

```bash
kubectl -n argocd patch application manual-fixed --type merge -p '{"spec":{"syncPolicy":{"automated":null}}}'
```
