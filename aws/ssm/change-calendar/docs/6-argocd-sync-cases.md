# 시나리오 6. Argo CD sync 정책별 동작

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | Argo CD가 관리하는 HPA와 Deployment를 Git 밖에서 patch했을 때 그 값이 유지되는 조건을 분류 |
| 쓰는 도구 | Argo CD Application의 `syncPolicy`, `ignoreDifferences`, Lambda의 `forceState` |
| 입력 | [manifests/argocd-apps](../manifests/argocd-apps), [manifests/argocd-apps-ignore](../manifests/argocd-apps-ignore) |
| 작업 | 1 selfHeal 원복 관측 → 2 manual 유지 관측 → 3 수동 sync 원복 → 4 `ignoreDifferences` 적용 → 5 selfHeal만 끈 경우 → 6 복구 |
| 달성할 것 | sync 정책 네 가지에서 사전 scaling 값이 살아남는지를 실측으로 구분합니다 |

## Argo CD는 patch한 값을 drift로 본다

[시나리오 5](5-eks-prescaling.md)의 Lambda는 Kubernetes API를 직접 patch합니다. Argo CD 입장에서 이 변경은 Git(이 실습에서는 Application의 Helm values)에 없는 값이므로 drift입니다. drift를 어떻게 처리하는지는 Application의 `syncPolicy`가 정하고, 그 결과에 따라 사전 scaling이 1초 안에 사라지기도 하고 다음 배포까지 남기도 합니다.

분류의 기준은 "auto sync를 켰는가"가 아니라 "selfHeal을 켰는가"입니다. auto sync는 Git이 바뀌었을 때 sync하는 기능이고, 클러스터 쪽이 바뀌었을 때 되돌리는 기능은 `selfHeal`이 따로 맡습니다. auto sync를 켜고 selfHeal을 끈 Application은 drift에 대해서는 manual과 같게 동작합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| auto sync | Git의 목표 상태가 바뀌면 Argo CD가 스스로 sync합니다. `syncPolicy.automated` | `autosync-hpa`, `autosync-fixed` |
| `selfHeal` | 클러스터의 실제 상태가 목표와 달라지면 Argo CD가 되돌립니다 | `automated.selfHeal: true` |
| drift | 실제 상태가 Git의 목표 상태와 다른 것. Application이 `OutOfSync`로 표시됩니다 | `replicas`가 2인데 4로 patch된 상태 |
| `ignoreDifferences` | 지정한 필드를 비교 대상에서 제외합니다 | `/spec/minReplicas`, `/spec/replicas` |
| `RespectIgnoreDifferences` | sync할 때도 제외한 필드를 덮어쓰지 않게 하는 sync option | `syncOptions`의 `RespectIgnoreDifferences=true` |

## 사전 scaling 값이 사라지는 문제

setup에서 만든 Application 4개에 Lambda를 `forceState=CLOSED`로 호출하면, `autosync` namespace의 값은 patch 응답이 돌아온 시점에 이미 2로 돌아가 있습니다. Lambda는 성공을 반환했고 CloudWatch Logs에도 `minReplicas: 4`가 남았는데 실제 Pod는 늘어나지 않습니다. 자동화 쪽 지표로는 드러나지 않는 실패이므로, 피크 직전에야 발견됩니다.

## 선택지 비교

| 방법 | 값이 유지되는가 | Git이 진실인가 | 고려사항 |
| --- | --- | --- | --- |
| selfHeal 유지, 직접 patch | 유지되지 않음 | 예 | 사전 scaling이 동작하지 않습니다 |
| `ignoreDifferences`와 `RespectIgnoreDifferences` | 유지됨 | replica 수만 제외 | Git의 `replicaCount`는 최초 배포에만 쓰이고, 이후 값은 캘린더 자동화가 책임집니다 |
| auto sync 끄기(manual) | 다음 수동 sync까지 유지됨 | 예 | Application이 계속 `OutOfSync`로 보이고, 피크 중 수동 sync가 값을 되돌립니다 |
| Git에 commit해서 변경 | 유지됨 | 예 | 캘린더 이벤트마다 commit과 원복 commit이 생기고, 파이프라인 지연이 lead time에 더해집니다. 이 실습에서는 다루지 않습니다 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| `autosync-hpa`, `autosync-fixed` | auto sync와 selfHeal을 켠 Application입니다 |
| `manual-hpa`, `manual-fixed` | auto sync를 끈 Application입니다 |
| Lambda `change-calendar-prescale` | `forceState`로 받은 상태에 맞춰 대상 4개를 patch합니다 |
| EventBridge rule `change-calendar-reconcile` | 5분마다 Lambda를 실행합니다. 이 시나리오에서는 관측을 방해하므로 잠시 끕니다 |

## 흐름

Lambda가 patch한 값을 Argo CD가 sync 정책에 따라 다르게 처리하는 흐름입니다.

```mermaid
flowchart TD
  patch["Lambda가 replicas를 2에서 4로 patch"] --> heal{"selfHeal 켜짐?"}
  heal -->|"예"| ignore{"ignoreDifferences에<br/>해당 필드 있음?"}
  heal -->|"아니오"| drift["4 유지, OutOfSync"]
  ignore -->|"아니오"| revert["즉시 2로 원복, Synced"]
  ignore -->|"예"| keep["4 유지, Synced"]
  drift --> manual["수동 sync 또는 Git 변경 시 2로 원복"]
```

## 실습

명령은 저장소 루트에서 시작합니다. 아래 두 함수를 셸에 정의해 두고 단계마다 씁니다. `show`는 대상 4개의 값과 Application 상태를 한 번에 출력하고, `force`는 [시나리오 5](5-eks-prescaling.md)의 `aws lambda invoke` 호출을 줄인 것입니다.

```bash
cd aws/ssm/change-calendar
export AWS_REGION=ap-northeast-2
show() {
  for ns in autosync manual; do
    echo "$ns hpa.minReplicas=$(kubectl -n $ns get hpa hpa-podinfo -o jsonpath='{.spec.minReplicas}') hpa-deploy.replicas=$(kubectl -n $ns get deploy hpa-podinfo -o jsonpath='{.spec.replicas}') fixed.replicas=$(kubectl -n $ns get deploy fixed-podinfo -o jsonpath='{.spec.replicas}')"
  done
  kubectl -n argocd get applications --no-headers
}
force() {
  aws lambda invoke --function-name change-calendar-prescale --cli-binary-format raw-in-base64-out \
    --payload "{\"forceState\":\"$1\"}" /tmp/prescale-out.json --query StatusCode
}
```

### 1. reconcile 중지 후 selfHeal의 원복 관측

`change-calendar-reconcile` rule은 5분마다 실제 캘린더 상태(OPEN)로 값을 되돌립니다. `forceState`로 넣은 값이 Argo CD 때문에 바뀌는지 reconcile 때문에 바뀌는지 구분할 수 없으므로 rule을 먼저 끕니다. 그 뒤 CLOSED를 강제로 적용하고 5초 뒤의 값을 봅니다.

```bash
aws events disable-rule --name change-calendar-reconcile
force CLOSED && sleep 5 && show
```

```text
200
autosync hpa.minReplicas=2 hpa-deploy.replicas=2 fixed.replicas=2
manual hpa.minReplicas=4 hpa-deploy.replicas=4 fixed.replicas=4
autosync-fixed   Synced      Healthy
autosync-hpa     Synced      Healthy
manual-fixed     OutOfSync   Progressing
manual-hpa       OutOfSync   Progressing
```

Lambda는 대상 4개를 모두 4로 patch했다고 응답했지만 `autosync`의 두 값은 2입니다. reconcile을 끄기 전에 같은 호출을 했을 때 `autosync-fixed`의 `status.operationState.finishedAt`은 `02:40:53Z`였고, Lambda 응답 직후인 `02:40:53Z`에 조회한 값이 이미 2였습니다. selfHeal은 patch와 같은 초 안에 값을 되돌렸습니다.

### 2. manual Application의 유지 관측

같은 상태로 70초를 더 기다려 `manual`의 값이 시간이 지나도 유지되는지 확인합니다.

```bash
sleep 70 && show
```

```text
autosync hpa.minReplicas=2 hpa-deploy.replicas=2 fixed.replicas=2
manual hpa.minReplicas=4 hpa-deploy.replicas=4 fixed.replicas=4
autosync-fixed   Synced      Healthy
autosync-hpa     Synced      Healthy
manual-fixed     OutOfSync   Healthy
manual-hpa       OutOfSync   Healthy
```

`manual`의 값은 4로 유지되고 Pod가 모두 떠서 `Healthy`가 되었습니다. Application은 `OutOfSync`로 남습니다. Argo CD는 drift를 감지하지만 되돌릴 권한을 받지 못한 상태입니다.

### 3. 수동 sync가 값을 되돌리는지 확인

피크 시간 중에 누군가 **Sync** 버튼을 누르는 상황을 재현합니다. Application의 `operation` 필드에 sync 요청을 써 넣습니다.

```bash
for app in manual-hpa manual-fixed; do
  kubectl -n argocd patch application "$app" --type merge -p '{"operation":{"sync":{"syncOptions":["CreateNamespace=true"]}}}'
done
sleep 15 && show
```

```text
autosync hpa.minReplicas=2 hpa-deploy.replicas=2 fixed.replicas=2
manual hpa.minReplicas=2 hpa-deploy.replicas=3 fixed.replicas=2
autosync-fixed   Synced   Healthy
autosync-hpa     Synced   Healthy
manual-fixed     Synced   Healthy
manual-hpa       Synced   Healthy
```

수동 sync 한 번에 `minReplicas`와 `fixed.replicas`가 2로 돌아갔습니다. manual 정책에서 사전 scaling 값은 "다음 sync 전까지"만 유효합니다. `hpa-deploy.replicas`가 2가 아니라 3인 이유는 [시나리오 5의 부록](5-eks-prescaling.md#부록-실무에서-얻는-것)에서 다룹니다.

### 4. selfHeal을 유지하면서 replica 필드만 제외

`autosync-*` Application을 `ignoreDifferences`가 들어간 버전으로 덮어씁니다. 두 파일은 [autosync-hpa-application.yaml](../manifests/argocd-apps-ignore/autosync-hpa-application.yaml)처럼 HPA의 `/spec/minReplicas`와 Deployment의 `/spec/replicas`를 비교에서 빼고, `RespectIgnoreDifferences=true`로 sync 때도 그 필드를 건드리지 않게 합니다. 적용한 뒤 다시 CLOSED를 강제하고 5초 뒤와 65초 뒤를 봅니다.

```bash
kubectl apply -f manifests/argocd-apps-ignore
sleep 10 && force CLOSED && sleep 5 && show && sleep 60 && show
```

```text
200
autosync hpa.minReplicas=4 hpa-deploy.replicas=2 fixed.replicas=4
manual hpa.minReplicas=4 hpa-deploy.replicas=3 fixed.replicas=4
autosync-fixed   Synced      Healthy
autosync-hpa     Synced      Healthy
manual-fixed     OutOfSync   Progressing
manual-hpa       OutOfSync   Progressing
autosync hpa.minReplicas=4 hpa-deploy.replicas=4 fixed.replicas=4
manual hpa.minReplicas=4 hpa-deploy.replicas=4 fixed.replicas=4
autosync-fixed   Synced      Healthy
autosync-hpa     Synced      Healthy
manual-fixed     OutOfSync   Healthy
manual-hpa       OutOfSync   Healthy
```

이번에는 `autosync`의 값이 4로 유지되고 Application도 `Synced`입니다. selfHeal은 켜진 채이므로 replica 외의 필드(image, resources 등)를 직접 고치면 여전히 되돌려집니다. 5초 시점에 `hpa-deploy.replicas`가 아직 2인 것은 HPA controller가 15초 주기로 `minReplicas`를 반영하기 때문입니다.

Argo CD 문서[2]에 따르면 `ignoreDifferences`만 넣고 `RespectIgnoreDifferences`를 빼면 비교에서는 빠지지만 sync가 일어날 때 Git 값으로 덮어써집니다. 명시적으로 sync를 요청해 값이 유지되는지 확인합니다.

```bash
kubectl -n argocd annotate application autosync-fixed argocd.argoproj.io/refresh=hard --overwrite
kubectl -n argocd patch application autosync-fixed --type merge -p '{"operation":{"sync":{"syncOptions":["CreateNamespace=true","RespectIgnoreDifferences=true"]}}}'
sleep 20 && kubectl -n autosync get deploy fixed-podinfo -o jsonpath='{.spec.replicas}{"\n"}'
```

```text
4
```

sync operation이 `Succeeded`로 끝난 뒤에도 `replicas`는 4입니다.

### 5. auto sync를 켜고 selfHeal만 끈 경우

`manual-fixed`는 지금 `replicas=4`로 `OutOfSync`입니다. 이 Application에 selfHeal 없는 auto sync를 켜고 45초를 기다린 뒤, 손으로 5까지 늘려 40초를 더 봅니다.

```bash
kubectl -n argocd patch application manual-fixed --type merge -p '{"spec":{"syncPolicy":{"automated":{"prune":true,"selfHeal":false}}}}'
sleep 45 && kubectl -n manual get deploy fixed-podinfo -o jsonpath='{.spec.replicas}{"\n"}'
kubectl -n manual scale deploy fixed-podinfo --replicas=5
sleep 40 && kubectl -n manual get deploy fixed-podinfo -o jsonpath='{.spec.replicas}{"\n"}'
kubectl -n argocd get application manual-fixed --no-headers
```

```text
4
deployment.apps/fixed-podinfo scaled
5
manual-fixed   OutOfSync   Healthy
```

auto sync가 켜져 있어도 값은 4, 5로 유지되고 Application은 `OutOfSync`입니다. Argo CD는 같은 revision과 같은 parameter 조합에 대해 auto sync를 한 번만 시도하므로, Git이 바뀌지 않는 한 drift를 되돌리지 않습니다. 반대로 말하면 피크 중에 다른 변경이 Git에 들어오는 순간 사전 scaling 값도 함께 되돌아갑니다.

### 6. 기준 상태 복구

`manual-fixed`의 auto sync를 다시 끄고, OPEN을 강제로 적용해 값을 baseline으로 돌린 뒤 reconcile rule을 켭니다. `kubectl apply`로 원래 파일을 다시 적용해도 `automated` 필드는 지워지지 않으므로 `null`로 patch합니다.

```bash
kubectl -n argocd patch application manual-fixed --type merge -p '{"spec":{"syncPolicy":{"automated":null}}}'
force OPEN && sleep 8 && show
aws events enable-rule --name change-calendar-reconcile
```

```text
200
autosync hpa.minReplicas=2 hpa-deploy.replicas=4 fixed.replicas=2
manual hpa.minReplicas=2 hpa-deploy.replicas=4 fixed.replicas=2
autosync-fixed   Synced   Healthy
autosync-hpa     Synced   Healthy
manual-fixed     Synced   Healthy
manual-hpa       Synced   Healthy
```

값이 Git과 같아지면서 `manual-*` Application도 `Synced`로 돌아왔습니다. `autosync-*`는 `ignoreDifferences` 버전을 그대로 둡니다.

## 실측 결과 정리

| sync 정책 | patch 직후 | 이후 | Application 상태 |
| --- | --- | --- | --- |
| auto sync, selfHeal 켬 | 같은 초 안에 2로 원복 | 2 | `Synced` |
| auto sync, selfHeal 켬, `ignoreDifferences`와 `RespectIgnoreDifferences` | 4 | 명시적 sync 뒤에도 4 | `Synced` |
| auto sync, selfHeal 끔 | 4 | Git이 바뀌기 전까지 유지 | `OutOfSync` |
| auto sync 끔(manual) | 4 | 수동 sync 한 번에 2로 원복 | `OutOfSync` |

## 부록. 실무에서 얻는 것

- HPA를 쓰는 Deployment는 manifest에 `replicas`를 두지 않는 것이 Argo CD 문서의 권장입니다[1]. podinfo chart도 `hpa.enabled=true`일 때 Deployment에서 `replicas`를 뺍니다. 그래서 HPA가 Pod 수를 바꿔도 drift가 아니며, 이 실습에서 제외해야 했던 필드는 HPA의 `minReplicas` 하나였습니다.
- `ignoreDifferences`를 쓰면 Git의 `replicaCount`를 바꿔도 클러스터에 반영되지 않습니다. baseline을 바꾸려면 Lambda의 `SCALE_TARGETS`도 함께 고쳐야 하고, 두 값이 어긋나면 reconcile이 5분마다 Lambda 쪽 값으로 덮어씁니다. replica 수의 책임이 Git에서 캘린더 자동화로 넘어간다는 점을 팀이 알고 있어야 합니다.
- manual 정책은 값이 유지되지만 `OutOfSync` 표시가 정상 상태와 사고 상태를 구분하지 못하게 만듭니다. 피크 시간에 Application이 `OutOfSync`인 것이 의도인지 알려면 Lambda 로그를 따로 봐야 합니다.
- 어느 방법이 맞는지는 팀이 Git을 어디까지 진실로 두는지에 달려 있습니다. replica 수까지 Git 이력으로 남겨야 하면 commit 방식이 맞고, 피크 대응의 지연과 commit 소음을 줄이는 쪽이 중요하면 `ignoreDifferences`가 맞습니다.

## 참고 문서

1. [Argo CD Best Practices: Leaving Room For Imperativeness](https://argo-cd.readthedocs.io/en/stable/user-guide/best_practices/#leaving-room-for-imperativeness)
2. [Argo CD Diffing Customization](https://argo-cd.readthedocs.io/en/stable/user-guide/diffing/)
3. [Argo CD Automated Sync Policy](https://argo-cd.readthedocs.io/en/stable/user-guide/auto_sync/)
