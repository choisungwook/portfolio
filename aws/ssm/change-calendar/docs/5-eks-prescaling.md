# 시나리오 5. EKS 사전 scaling

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 캘린더가 CLOSED인 동안 EKS workload의 최소 Pod 수를 늘리고 OPEN이 되면 되돌림 |
| 쓰는 도구 | Lambda `change-calendar-prescale`, EKS access entry, Kubernetes RBAC, EventBridge schedule |
| 입력 | Terraform 변수 `scale_targets`(대상 4개, baseline 2, scaled 4) |
| 작업 | 1 인증 경로 확인 → 2 권한 범위 확인 → 3 Lambda 한 번 호출 → 4 실제 전환 관측 → 5 주기 보정 확인 |
| 달성할 것 | HPA가 있는 workload와 없는 workload를 각각 어떤 필드로 조정하는지, 전환 뒤 Pod가 준비되기까지 걸리는 시간을 확인합니다 |

## EKS는 이벤트를 받지 않고, 받은 쪽이 Kubernetes API를 호출한다

EventBridge의 대상에는 Kubernetes API가 없습니다. 그래서 "EKS가 캘린더 이벤트를 받는다"는 구성은 실제로는 이벤트를 받은 Lambda가 EKS API endpoint에 patch 요청을 보내는 구성입니다. [시나리오 1](1-feature-map.md#eks가-캘린더-이벤트를-받는-방법)의 세 구성 가운데 "밖에서 밀어 넣기"에 해당합니다.

조정하는 필드는 workload에 HPA가 있는지에 따라 다릅니다. HPA가 있으면 Deployment의 `replicas`는 HPA가 계속 덮어쓰므로 건드려도 소용이 없고, HPA의 `minReplicas`를 올려야 합니다. HPA는 metric과 무관하게 현재 Pod 수가 `minReplicas`보다 적으면 그 수까지 늘립니다. HPA가 없으면 Deployment의 `replicas`를 직접 바꿉니다.

이 Lambda가 하지 않는 일도 있습니다. 노드를 늘리지 않습니다. Pod가 늘어날 자리가 없으면 `Pending`으로 남고, 그 뒤는 Cluster Autoscaler나 Karpenter의 일입니다. 이 실습은 노드 3대에 여유가 있는 상태에서 진행합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| baseline | 캘린더가 OPEN일 때의 값 | `2` |
| scaled | 캘린더가 CLOSED일 때의 값 | `4` |
| access entry | IAM principal을 Kubernetes 사용자와 group에 연결하는 EKS 리소스 | role `change-calendar-prescale` → group `calendar-prescaler` |
| `scale` subresource | Deployment 전체가 아니라 replica 수만 다루는 API 경로 | `/apis/apps/v1/namespaces/autosync/deployments/fixed-podinfo/scale` |
| reconcile | 이벤트와 무관하게 현재 캘린더 상태로 값을 다시 맞추는 주기 실행 | `rate(5 minutes)` |

## HPA만으로는 날짜가 정해진 피크에 늦는 이유

HPA는 부하가 올라간 뒤에 반응합니다. metric 수집 주기, HPA의 계산 주기, Pod의 기동 시간, 노드 추가 시간이 모두 지나야 용량이 늘어납니다. 티켓 오픈처럼 정각에 트래픽이 수직으로 오르는 피크에서는 그 지연 동안 요청이 실패합니다. 피크 시각을 미리 알고 있다면 부하가 오기 전에 최솟값을 올려 두는 편이 단순하고, HPA는 그 위에서 추가 증설만 맡으면 됩니다.

## 같은 일을 하는 다른 방법

| 방법 | 일정이 있는 곳 | 배포 차단과 같은 기준을 쓰는가 | 고려사항 |
| --- | --- | --- | --- |
| Change Calendar와 Lambda | 캘린더 한 곳 | 예 | Lambda, access entry, RBAC을 운영해야 합니다 |
| KEDA cron scaler | ScaledObject마다 | 아니오 | 클러스터 안에서 끝나지만 일정이 workload마다 흩어집니다 |
| Kubernetes CronJob으로 `kubectl patch` | CronJob마다 | 아니오 | 증설과 원복을 CronJob 두 개로 관리합니다 |
| 사람이 직접 조정 | 공지 | 아니오 | 원복을 잊기 쉽습니다 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| Lambda `change-calendar-prescale` | `GetCalendarState`를 조회하고 대상마다 patch를 보냅니다([prescale.py](../terraform/lambda/prescale.py)) |
| EKS access entry | Lambda role을 `calendar-prescaler` group으로 인증합니다([eks.tf](../terraform/eks.tf)) |
| ClusterRole `calendar-prescaler` | HPA patch와 Deployment `scale` patch만 허용합니다([manifests/rbac](../manifests/rbac)) |
| EventBridge rule `change-calendar-state-change` | 전환 시점에 Lambda를 실행합니다 |
| EventBridge rule `change-calendar-reconcile` | 5분마다 Lambda를 실행해 놓친 전환을 보정합니다 |

## 흐름

전환 이벤트와 주기 실행이 같은 Lambda를 호출하고, Lambda가 캘린더 상태를 조회해 Kubernetes API를 patch하는 흐름입니다.

```mermaid
sequenceDiagram
  participant EB as EventBridge
  participant Fn as Lambda
  participant Cal as Change Calendar
  participant K8s as EKS API
  participant HPA as HPA controller
  EB->>Fn: Calendar State Change 또는 5분 주기
  Fn->>Cal: GetCalendarState
  Cal-->>Fn: CLOSED
  Fn->>K8s: PATCH hpa minReplicas=4 (STS 서명 token)
  Fn->>K8s: PATCH deployments/scale replicas=4
  K8s-->>HPA: minReplicas 변경 감지
  HPA->>K8s: Deployment를 4로 증설
```

## 실습

명령은 저장소 루트에서 시작합니다.

### 1. Lambda role이 Kubernetes group으로 매핑되는지 확인

Lambda는 kubeconfig 없이 자기 IAM role로 EKS에 인증합니다. STS `GetCallerIdentity` 요청을 서명해 bearer token으로 만들고([prescale.py의 `eks_token`](../terraform/lambda/prescale.py)), EKS는 그 서명의 주인을 access entry에서 찾아 Kubernetes group을 부여합니다.

```bash
cd aws/ssm/change-calendar
export AWS_REGION=ap-northeast-2
aws eks describe-access-entry --cluster-name change-calendar \
  --principal-arn "$(aws iam get-role --role-name change-calendar-prescale --query Role.Arn --output text)" \
  --query 'accessEntry.{principalArn:principalArn,kubernetesGroups:kubernetesGroups,type:type}'
```

```text
{
    "principalArn": "arn:aws:iam::<계정 ID>:role/change-calendar-prescale",
    "kubernetesGroups": [
        "calendar-prescaler"
    ],
    "type": "STANDARD"
}
```

access entry에는 access policy를 붙이지 않았습니다. `AmazonEKSEditPolicy` 같은 관리형 policy는 범위가 넓어서, group만 부여하고 실제 권한은 RBAC으로 좁힙니다.

### 2. group의 권한 범위 확인

`calendar-prescaler` group으로 가장해 허용된 동작과 막힌 동작을 확인합니다. `scale` subresource는 `--subresource` 옵션으로 지정합니다.

```bash
kubectl auth can-i patch horizontalpodautoscalers -n autosync --as=lambda --as-group=calendar-prescaler
kubectl auth can-i patch deployments --subresource=scale -n autosync --as=lambda --as-group=calendar-prescaler
kubectl auth can-i patch deployments -n autosync --as=lambda --as-group=calendar-prescaler
kubectl auth can-i get secrets -n autosync --as=lambda --as-group=calendar-prescaler
```

```text
yes
yes
no
no
```

Deployment 자체의 patch는 막혀 있어 Lambda가 image나 환경 변수를 바꿀 수 없고, replica 수만 바꿀 수 있습니다.

### 3. Lambda를 한 번 호출해 patch 결과 확인

빈 payload로 호출하면 Lambda가 현재 캘린더 상태를 조회해 그 상태의 값을 적용합니다. 응답의 `calendarState`가 조회한 상태이고 `applied`가 대상별로 보낸 값입니다.

```bash
aws lambda invoke --function-name change-calendar-prescale --cli-binary-format raw-in-base64-out \
  --payload '{}' /tmp/prescale-out.json --query StatusCode
python3 -m json.tool /tmp/prescale-out.json
```

```text
200
{
    "eventState": null,
    "calendarState": "OPEN",
    "appliedState": "OPEN",
    "applied": [
        {
            "kind": "hpa",
            "namespace": "autosync",
            "name": "hpa-podinfo",
            "minReplicas": 2
        },
        {
            "kind": "deployment",
            "namespace": "autosync",
            "name": "fixed-podinfo",
            "replicas": 2
        },
        {
            "kind": "hpa",
            "namespace": "manual",
            "name": "hpa-podinfo",
            "minReplicas": 2
        },
        {
            "kind": "deployment",
            "namespace": "manual",
            "name": "fixed-podinfo",
            "replicas": 2
        }
    ]
}
```

캘린더가 OPEN이라 baseline인 2를 보냈습니다. `eventState`는 EventBridge 이벤트의 `detail.state`를 기록하는 칸인데 직접 호출이라 비어 있습니다. Lambda는 이벤트로 호출되어도 `eventState`를 로그에만 남기고 `calendarState`를 따릅니다. 이벤트가 늦게 도착해 그 사이 상태가 다시 바뀌었더라도 현재 상태에 맞는 값이 적용되게 하기 위해서입니다.

캘린더 전환을 기다리지 않고 CLOSED의 동작을 보려면 payload에 `{"forceState":"CLOSED"}`를 넣습니다. 이 방법은 [시나리오 6](6-argocd-sync-cases.md)에서 씁니다.

### 4. 실제 전환에서 Pod가 준비되기까지의 시간 관측

캘린더 이벤트의 시작 시각 전후로 대상 값을 반복 조회합니다. 아래 명령은 12초마다 캘린더 상태, HPA의 `minReplicas`, 두 Deployment의 `spec.replicas/status.readyReplicas`를 한 줄로 출력합니다. `autosync` Application은 시나리오 6의 `ignoreDifferences` 버전이 적용된 상태입니다.

```bash
while true; do
  echo "$(date -u +%T) cal=$(aws ssm get-calendar-state --calendar-names peak-event-calendar --query State --output text)" \
    "hpa.min=$(kubectl -n autosync get hpa hpa-podinfo -o jsonpath='{.spec.minReplicas}')" \
    "hpa.deploy=$(kubectl -n autosync get deploy hpa-podinfo -o jsonpath='{.spec.replicas}/{.status.readyReplicas}')" \
    "fixed=$(kubectl -n autosync get deploy fixed-podinfo -o jsonpath='{.spec.replicas}/{.status.readyReplicas}')"
  sleep 12
done
```

```text
02:59:46 cal=OPEN hpa.min=2 hpa.deploy=2/2 fixed=2/2
03:00:01 cal=CLOSED hpa.min=2 hpa.deploy=2/2 fixed=2/2
03:00:16 cal=CLOSED hpa.min=2 hpa.deploy=2/2 fixed=2/2
03:00:31 cal=CLOSED hpa.min=4 hpa.deploy=2/2 fixed=4/2
03:00:46 cal=CLOSED hpa.min=4 hpa.deploy=4/3 fixed=4/4
03:01:00 cal=CLOSED hpa.min=4 hpa.deploy=4/4 fixed=4/4
```

03:00:00Z에 캘린더가 CLOSED가 되었고 Lambda 로그에는 03:00:28Z에 patch를 보낸 기록이 남았습니다. HPA가 없는 `fixed-podinfo`는 patch 즉시 `replicas`가 4가 되어 03:00:46Z에 4개가 모두 준비되었습니다. HPA가 있는 `hpa-podinfo`는 `minReplicas`가 먼저 4가 되고, HPA controller의 다음 계산 주기(15초)에 Deployment가 4로 바뀌어 03:01:00Z에 준비가 끝났습니다. 전환부터 준비 완료까지 HPA가 없으면 46초, 있으면 60초가 걸렸고 그중 26초는 이벤트 전달 지연입니다.

종료 시각의 관측값은 다음과 같습니다.

```text
03:11:55 cal=CLOSED hpa.min=4 hpa.deploy=4/4 fixed=4/4
03:12:10 cal=OPEN hpa.min=2 hpa.deploy=4/4 fixed=2/2
03:12:24 cal=OPEN hpa.min=2 hpa.deploy=2/2 fixed=2/2
```

03:12:00Z에 OPEN이 되고 10초 안에 `minReplicas`와 `fixed`가 2로 돌아갔으며, HPA가 그다음 주기에 Deployment를 2로 줄였습니다.

### 5. 주기 실행이 값을 보정하는지 확인

`change-calendar-reconcile` rule은 5분마다 같은 Lambda를 실행합니다. Lambda 로그에서 `eventState`가 `null`인 줄이 주기 실행입니다.

```bash
aws logs tail /aws/lambda/change-calendar-prescale --since 15m --format short | grep '"eventState"' | cut -c1-110
```

```text
2026-12-19T02:58:56 {"eventState": null, "calendarState": "OPEN", "appliedState": "OPEN", "applied": [{"kind": "h
2026-12-19T03:00:28 {"eventState": "CLOSED", "calendarState": "CLOSED", "appliedState": "CLOSED", "applied": [{"ki
2026-12-19T03:03:57 {"eventState": null, "calendarState": "CLOSED", "appliedState": "CLOSED", "applied": [{"kind":
2026-12-19T03:08:56 {"eventState": null, "calendarState": "CLOSED", "appliedState": "CLOSED", "applied": [{"kind":
2026-12-19T03:12:02 {"eventState": "OPEN", "calendarState": "OPEN", "appliedState": "OPEN", "applied": [{"kind": "
```

전환 이벤트로 실행된 두 번(03:00:28Z, 03:12:02Z) 사이에 주기 실행이 같은 값을 다시 보냈습니다. 값이 이미 같으면 patch는 아무것도 바꾸지 않습니다. 03:00의 이벤트가 전달되지 않았더라도 03:03:57Z의 주기 실행이 4를 적용했을 것이므로, 전환 반영의 상한은 문서상 15분이 아니라 조회 주기인 5분이 됩니다.

주기 실행에는 대가가 있습니다. 누군가 `kubectl scale`로 직접 바꾼 값도 5분 안에 baseline이나 scaled로 되돌아갑니다. reconcile rule을 켠 채 `forceState`로 CLOSED를 넣었을 때(02:40:53Z)는 22초 뒤인 02:41:15Z의 주기 실행이 값을 baseline으로 되돌렸습니다. 시나리오 6이 실험 전에 이 rule을 끄는 이유입니다.

## 부록. 실무에서 얻는 것

- 캘린더 이벤트의 시작 시각은 피크 시각이 아니라 "Pod가 준비되어 있어야 하는 시각에서 lead time을 뺀 시각"입니다. 이 실습의 실측으로는 60초면 충분했지만 image가 캐시된 작은 Pod 2개를 더한 결과입니다. 노드 증설이 필요한 규모라면 노드 기동 시간이 lead time의 대부분을 차지합니다.
- `minReplicas`를 내린 뒤 Pod가 줄어드는 속도는 일정하지 않았습니다. Pod가 오래 떠 있던 03:12Z에는 다음 주기에 바로 2가 되었지만, 증설 직후 곧바로 내린 경우에는 3에서 1분 이상 머물렀습니다. HPA는 최근 5분의 계산 결과 중 가장 큰 값을 따르는데(scale down stabilization), 막 기동한 Pod의 CPU 사용률이 그 구간에 포함되었기 때문으로 보입니다. 원복 직후의 Pod 수로 자동화의 성공 여부를 판정하면 오판할 수 있습니다.
- Lambda의 baseline은 Terraform 변수에 있고 Git의 `replicaCount`와 별개입니다. 두 값이 어긋나면 Lambda 쪽이 이깁니다. 대상이 늘어나면 baseline을 변수에 두지 않고 patch 전의 값을 annotation에 기록해 두었다가 복원하는 방식을 검토할 만합니다.
- Lambda는 EKS의 public endpoint로 접속합니다. endpoint가 private이면 Lambda를 VPC 안에 두거나, 클러스터 안의 CronJob이 `GetCalendarState`를 조회하는 구성으로 바꿉니다.
- 같은 patch를 CodeBuild에서 `kubectl`로 실행할 수도 있습니다. 네 번의 전환에서 이벤트 생성부터 실행까지 CodeBuild는 5~7초, Lambda는 1~10초가 걸려 뚜렷한 차이가 없었습니다. patch에 `kubectl`이나 Helm이 필요하거나 기존 배포 파이프라인의 권한을 재사용하고 싶다면 CodeBuild도 선택지입니다.

## 참고 문서

1. [Horizontal Pod Autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)
2. [Grant IAM users access to Kubernetes with EKS access entries](https://docs.aws.amazon.com/eks/latest/userguide/access-entries.html)
