# 3. In-place Pod-level resize: 재시작 없이 예산 변경

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | In-place Pod-level resize |
| 사용 도구 | `kubectl patch --subresource resize`, [`scripts/resize-status.sh`](../scripts/resize-status.sh), [`scripts/pod-cgroup.sh`](../scripts/pod-cgroup.sh) |
| 입력 | [시나리오 2](./2-pod-level-resources.md)에서 만든 `shared-budget`, `per-container`, `capped-sidecar` |
| 작업 | 1. 기준 상태 기록, 2. 예산 확대, 3. 일반 patch 거부 확인, 4. node 크기를 넘는 요청, 5. 자리가 없을 때의 `Deferred`, 6. 사용 중인 메모리보다 낮은 limit |
| 달성할 것 | resize 요청이 `spec`, `status`, cgroup에 반영되는 순서와, 반영이 미뤄지는 두 가지 조건을 설명할 수 있는 상태 |

## resize는 spec을 바꾸는 요청이고, 적용은 kubelet이 결정한다

Pod의 `spec.resources`는 원래 생성 후에 바꿀 수 없는 필드입니다. In-place Pod-level resize는 `resize`라는 subresource를 통해서만 이 필드를 바꾸게 합니다. API server가 요청을 받으면 `spec.resources`가 즉시 바뀌지만, 이 시점의 `spec`은 원하는 값일 뿐입니다. kubelet이 node의 여유와 현재 사용량을 확인하고 cgroup을 고친 뒤에야 `status.resources`가 같은 값이 됩니다.

그래서 resize의 결과는 세 필드를 나란히 놓아야 읽을 수 있습니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| `resize` subresource | `spec.resources`를 바꿀 수 있는 유일한 API 경로 | `kubectl patch pod shared-budget --subresource resize` |
| `spec.resources` | 사용자가 원하는 값 | 5단계에서 CPU `3` |
| `status.allocatedResources` | kubelet이 받아들인 request. 받아들이기 전에는 이전 값 | 5단계 대기 중 `cpu: 1` |
| `status.resources` | kubelet이 cgroup에 실제로 적용한 값 | 5단계 대기 중 limits `cpu: 2` |
| `PodResizePending` | kubelet이 아직 요청을 받아들이지 못한 상태를 알리는 condition. reason은 `Deferred` 또는 `Infeasible` | 5단계의 `Deferred` |
| `PodResizeInProgress` | 받아들였지만 cgroup 적용이 끝나지 않은 상태를 알리는 condition | 6단계의 reason `Error` |

## 예산을 바꾸려고 Pod를 다시 만들면 비용이 크다

Pod-level resources로 예산을 Pod 하나에 모으면, 그 숫자를 조정할 일도 Pod 단위로 생깁니다. resize가 없으면 예산을 바꾸는 방법은 Pod template을 고쳐 Pod를 새로 만드는 것뿐입니다. JVM처럼 시작이 느린 process, 메모리에 cache를 채운 process, 긴 연결을 유지하는 process는 재시작할 때마다 warm-up 시간과 연결 재수립 비용을 냅니다. 부하가 몰리는 시간에만 CPU를 늘렸다가 줄이는 운영은 재시작 비용 때문에 하기 어렵습니다.

| 방식 | container 재시작 | node 이동 가능성 | 적용 대상 |
| --- | --- | --- | --- |
| Pod template 수정 후 재생성 | 있음 | 있음 (다시 scheduling) | container 값, Pod 값 |
| container 단위 in-place resize (v1.35 Stable) | 없음 (`resizePolicy`에 따라 다름) | 없음 | `spec.containers[].resources` |
| In-place Pod-level resize | 없음 | 없음 | `spec.resources` |

재시작이 없다는 것은 다른 node로 옮길 수도 없다는 뜻입니다. 지금 node에 자리가 없으면 resize는 자리가 날 때까지 기다립니다. 이 동작은 5단계에서 확인합니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| kube-apiserver | `resize` subresource로 온 요청만 받아 `spec.resources`를 수정. node의 allocatable을 넘는 요청은 여기서 거부 |
| kubelet | node의 남은 request 여유를 계산해 요청을 받아들이거나 `Deferred`로 표시. 받아들인 값을 cgroup에 적용하고 `status`를 갱신 |
| container runtime | 실행 중인 container의 cgroup 값을 수정. process는 그대로 유지 |

## 흐름

5단계에서 관측하는 순서를 시간 순으로 그린 것입니다. 자리가 없어 대기하다가 다른 Pod가 지워진 뒤 적용됩니다.

```mermaid
sequenceDiagram
  participant U as 사용자
  participant A as kube-apiserver
  participant K as kubelet
  participant C as cgroup
  U->>A: patch --subresource resize (cpu 3)
  A->>A: spec.resources = cpu 3
  A-->>K: 변경된 spec
  K->>K: node 여유 계산 (requested 3000 + used 1950 > 4000)
  K-->>A: PodResizePending, reason Deferred
  Note over K,C: cgroup은 이전 값 2.00 core 유지
  U->>A: 다른 Pod 2개 삭제
  K->>K: 여유 재계산 (3000 + 950 <= 4000)
  K->>C: Pod cgroup CPU quota 3.00 core
  K-->>A: status.resources = cpu 3, condition 제거
```

## 실습

시작 위치는 `kubernetes/pod-level-resources`입니다. 시나리오 2의 세 Pod가 실행 중이어야 5단계의 수치가 맞습니다.

### 1. resize 전 기준 상태 기록

[`scripts/resize-status.sh`](../scripts/resize-status.sh)는 `spec.resources`, `status.resources`, `status.allocatedResources`, container별 재시작 횟수와 container ID 앞 12자리, resize 관련 condition을 출력합니다.

```bash
scripts/resize-status.sh shared-budget
```

`container` 줄의 ID 두 개를 기억해 둡니다. 이 값은 실행마다 다르고, 이후 단계에서 같은 값이 유지되면 container가 재시작하지 않은 것입니다.

```text
spec      = {"limits":{"cpu":"1","memory":"256Mi"},"requests":{"cpu":"500m","memory":"128Mi"}}
status    = {"limits":{"cpu":"1","memory":"256Mi"},"requests":{"cpu":"500m","memory":"128Mi"}}
allocated = {"cpu":"500m","memory":"128Mi"}
restarts  = app:0 sidecar:0 
container = bed1e1a52dd4 eb3b0587bbdb 
```

### 2. Pod 예산을 두 배로 확대

`--subresource resize`로 requests와 limits를 모두 두 배로 올립니다.

```bash
kubectl patch pod shared-budget --subresource resize --type merge \
  -p '{"spec":{"resources":{"requests":{"cpu":"1","memory":"256Mi"},"limits":{"cpu":"2","memory":"512Mi"}}}}'
sleep 3
scripts/resize-status.sh shared-budget
scripts/pod-cgroup.sh shared-budget
```

3초 뒤 `spec`, `status`, `allocated`가 모두 새 값이고 `restarts`와 container ID는 그대로입니다. cgroup의 `pod` 줄도 2.00 core, 512Mi로 바뀌었습니다.

```text
spec      = {"limits":{"cpu":"2","memory":"512Mi"},"requests":{"cpu":"1","memory":"256Mi"}}
status    = {"limits":{"cpu":"2","memory":"512Mi"},"requests":{"cpu":"1","memory":"256Mi"}}
allocated = {"cpu":"1","memory":"256Mi"}
restarts  = app:0 sidecar:0 
container = bed1e1a52dd4 eb3b0587bbdb 
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT
pod       2.00 core  512Mi      shares=1024
app       2.00 core  512Mi      shares=2
sidecar   2.00 core  512Mi      shares=2
```

container의 `CPU_WEIGHT`가 `shares=1024`에서 `shares=2`로 바뀐 것은 이 실측 환경(v1.38.0, cgroup v1)에서 resize 후에 관측한 값입니다. 두 container의 가중치가 서로 같으므로 Pod 안의 배분 비율은 달라지지 않습니다.

kubelet이 남긴 event에서 시작과 완료를 확인합니다.

```bash
kubectl get events --field-selector involvedObject.name=shared-budget | grep Resize
```

`ResizeStarted`와 `ResizeCompleted`가 같은 초에 기록됩니다.

```text
3s          Normal    ResizeStarted      pod/shared-budget   Pod resize started: {"containers":[{"name":"app","resources":{}},{"name":"sidecar","resources":{}}],"generation":2}
3s          Normal    ResizeCompleted    pod/shared-budget   Pod resize completed: {"containers":[{"name":"app","resources":{}},{"name":"sidecar","resources":{}}],"generation":2}
```

### 3. subresource 없이 같은 필드 수정 시도

`--subresource resize`를 빼고 `spec.resources`를 patch하면 어떻게 되는지 확인합니다.

```bash
kubectl patch pod shared-budget --type merge -p '{"spec":{"resources":{"limits":{"cpu":"3"}}}}'
```

API server가 거부합니다. Pod의 일반 update로 바꿀 수 있는 필드 목록에 `spec.resources`가 없기 때문입니다. RBAC에서도 `pods/resize`는 `pods`와 별개의 resource이므로 resize 권한을 따로 줄 수 있습니다.

```text
The Pod "shared-budget" is invalid: spec: Forbidden: pod updates may not change fields other than `spec.containers[*].image`,`spec.initContainers[*].image`,`spec.activeDeadlineSeconds`,`spec.tolerations` ...
```

### 4. node 크기를 넘는 값으로 resize 요청

node의 allocatable CPU는 4입니다. 이보다 큰 64를 요청합니다.

```bash
kubectl patch pod shared-budget --subresource resize --type merge \
  -p '{"spec":{"resources":{"requests":{"cpu":"64"},"limits":{"cpu":"64"}}}}'
```

어떤 Pod를 지워도 들어갈 수 없는 크기이므로 API server가 요청 자체를 거부하고 `spec`은 바뀌지 않습니다.

```text
Error from server (Forbidden): pods "shared-budget" is forbidden: node didn't have enough allocatable resources: cpu, requested: 64000, allocatable: 4000
```

### 5. node에 자리가 없을 때 resize 요청

이번에는 node 크기 안이지만 지금은 자리가 없는 값을 요청합니다. 실측 환경에서는 다른 Pod의 CPU request 합계가 1950m(`kube-system` 950m, `per-container` 500m, `capped-sidecar` 500m)이라 3 core를 요청하면 합계가 4950m이 됩니다. node의 CPU 수가 다르면 `kubectl get node plr-control-plane -o jsonpath='{.status.allocatable.cpu}'`에서 1을 뺀 값을 넣습니다.

```bash
kubectl patch pod shared-budget --subresource resize --type merge \
  -p '{"spec":{"resources":{"requests":{"cpu":"3"},"limits":{"cpu":"3"}}}}'
sleep 4
scripts/resize-status.sh shared-budget
scripts/pod-cgroup.sh shared-budget
```

4단계와 달리 요청은 받아들여져 `spec`이 3으로 바뀌었습니다. 그러나 `status`와 `allocated`는 이전 값이고, cgroup도 2.00 core 그대로입니다. kubelet이 `PodResizePending` condition에 reason `Deferred`와 계산 근거를 남깁니다.

```text
spec      = {"limits":{"cpu":"3","memory":"512Mi"},"requests":{"cpu":"3","memory":"256Mi"}}
status    = {"limits":{"cpu":"2","memory":"512Mi"},"requests":{"cpu":"1","memory":"256Mi"}}
allocated = {"cpu":"1","memory":"256Mi"}
restarts  = app:0 sidecar:0 
container = bed1e1a52dd4 eb3b0587bbdb 
PodResizePending|True|Deferred|Node didn't have enough resource: cpu, requested: 3000, used: 1950, capacity: 4000
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT
pod       2.00 core  512Mi      shares=1024
app       2.00 core  512Mi      shares=2
sidecar   2.00 core  512Mi      shares=2
```

대기 중인 요청이 node의 할당 내역에 어떻게 잡히는지도 확인합니다.

```bash
kubectl describe node plr-control-plane | grep -E "^  cpu "
```

아직 적용되지 않은 3 core가 request 합계에 포함되어 123%로 나옵니다. 대기 중인 resize가 있는 node에는 새 Pod가 들어오기 어렵습니다.

```text
  cpu                4950m (123%)  5 (125%)
```

이제 다른 두 Pod를 지워 자리를 만듭니다.

```bash
kubectl delete pod per-container capped-sidecar
sleep 8
scripts/resize-status.sh shared-budget
scripts/pod-cgroup.sh shared-budget
```

resize 요청을 다시 보내지 않았는데 kubelet이 대기 중이던 요청을 적용했습니다. 실측에서는 삭제 후 5초 안에 `status`가 바뀌었습니다. condition은 사라지고 container ID는 여전히 같습니다.

```text
spec      = {"limits":{"cpu":"3","memory":"512Mi"},"requests":{"cpu":"3","memory":"256Mi"}}
status    = {"limits":{"cpu":"3","memory":"512Mi"},"requests":{"cpu":"3","memory":"256Mi"}}
allocated = {"cpu":"3","memory":"256Mi"}
restarts  = app:0 sidecar:0 
container = bed1e1a52dd4 eb3b0587bbdb 
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT
pod       3.00 core  512Mi      shares=3072
app       3.00 core  512Mi      shares=2
sidecar   3.00 core  512Mi      shares=2
```

### 6. 사용 중인 메모리보다 낮은 limit으로 축소

`app`에서 160MB를 60초 동안 잡고 있게 한 뒤, 메모리 limit을 128Mi로 줄이고 CPU도 처음 값으로 되돌리는 요청을 보냅니다.

```bash
kubectl exec shared-budget -c app -- sh -c 'nohup awk "BEGIN{s=sprintf(\"%160000000s\",\"\");system(\"sleep 60\")}" >/dev/null 2>&1 &'
sleep 3
kubectl patch pod shared-budget --subresource resize --type merge \
  -p '{"spec":{"resources":{"requests":{"cpu":"500m","memory":"128Mi"},"limits":{"cpu":"1","memory":"128Mi"}}}}'
sleep 20
scripts/resize-status.sh shared-budget
scripts/pod-cgroup.sh shared-budget
```

request를 줄이는 것은 node 여유와 무관하므로 kubelet이 바로 받아들여 `allocated`가 새 값이 됩니다. 그러나 cgroup 적용 단계에서 현재 사용량 161MB가 새 limit 128Mi보다 커서 멈춥니다. kubelet은 process를 죽여 limit을 맞추지 않고 `PodResizeInProgress` condition에 reason `Error`를 남긴 채 재시도합니다. 같은 요청에 들어 있던 CPU 축소도 함께 미뤄져 cgroup은 3.00 core 그대로입니다.

```text
spec      = {"limits":{"cpu":"1","memory":"128Mi"},"requests":{"cpu":"500m","memory":"128Mi"}}
status    = {"limits":{"cpu":"3","memory":"512Mi"},"requests":{"cpu":"3","memory":"128Mi"}}
allocated = {"cpu":"500m","memory":"128Mi"}
restarts  = app:0 sidecar:0 
container = bed1e1a52dd4 eb3b0587bbdb 
PodResizeInProgress|True|Error|cannot decrease memory limits: attempting to set container "app" memory limit (134217728) below current usage (161484800)
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT
pod       3.00 core  512Mi      shares=3072
app       3.00 core  512Mi      shares=2
sidecar   3.00 core  512Mi      shares=2
```

kubelet이 재시도할 때마다 남기는 event도 확인합니다.

```bash
kubectl get events --field-selector involvedObject.name=shared-budget | grep ResizeError
```

`ResizeError` event의 `error`에 같은 사유가 들어 있습니다. 실측에서는 약 15초 간격으로 반복되었습니다.

```text
66s         Warning   ResizeError        pod/shared-budget   Pod resize error: {"containers":[{"name":"app","resources":{}},{"name":"sidecar","resources":{}}],"generation":4,"error":"cannot decrease memory limits: attempting to set container \"app\" memory limit (134217728) below current usage (161484800)"}
```

`awk`가 60초 뒤 끝나 메모리가 풀리면 kubelet의 재시도가 성공합니다. 1분쯤 기다린 뒤 다시 확인합니다.

```bash
sleep 50
scripts/resize-status.sh shared-budget
scripts/pod-cgroup.sh shared-budget
```

실측에서는 patch 후 약 68초에 적용이 끝났습니다. 메모리와 CPU가 함께 내려갔고 재시작은 없습니다.

```text
spec      = {"limits":{"cpu":"1","memory":"128Mi"},"requests":{"cpu":"500m","memory":"128Mi"}}
status    = {"limits":{"cpu":"1","memory":"128Mi"},"requests":{"cpu":"500m","memory":"128Mi"}}
allocated = {"cpu":"500m","memory":"128Mi"}
restarts  = app:0 sidecar:0 
container = bed1e1a52dd4 eb3b0587bbdb 
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT
pod       1.00 core  128Mi      shares=512
app       1.00 core  128Mi      shares=2
sidecar   1.00 core  128Mi      shares=2
```

실습을 마쳤으면 Pod를 지웁니다. 클러스터 삭제는 [실습 환경 준비의 정리](./setup.md#정리)에 있습니다.

```bash
kubectl delete pod shared-budget
```

## 부록. 실무에서 얻는 것

- **patch가 성공했다고 resize가 끝난 것은 아닙니다.** 5단계와 6단계 모두 `kubectl patch`는 `patched`를 출력했지만 cgroup은 바뀌지 않았습니다. 자동화에서는 `status.resources`가 `spec.resources`와 같아졌는지, `PodResizePending`이나 `PodResizeInProgress` condition이 남아 있는지를 완료 조건으로 삼아야 합니다.
- **대기 중인 확대 요청은 node의 자리를 미리 차지합니다.** 5단계에서 적용되지 않은 3 core가 request 합계에 들어가 123%가 되었습니다. 여러 Pod에 확대 요청을 한꺼번에 보내면 적용된 것은 없는데 node가 가득 찬 것으로 계산될 수 있습니다.
- **메모리 limit 축소는 사용량이 먼저 내려가야 적용됩니다.** kubelet은 사용 중인 메모리보다 낮은 limit을 적용하지 않고 재시도합니다. 메모리를 스스로 반환하지 않는 runtime에서는 축소 요청이 오래 `InProgress`로 남을 수 있습니다.
- **한 요청에 담은 변경은 함께 미뤄집니다.** 6단계에서 메모리 때문에 CPU 축소까지 68초 동안 적용되지 않았습니다. 급한 변경과 조건이 붙는 변경은 요청을 나누는 편이 결과를 예측하기 쉽습니다.
- **Deployment의 Pod template은 바뀌지 않습니다.** resize는 Pod 하나의 `spec`을 고칩니다. controller가 그 Pod를 새로 만들면 template의 값으로 돌아갑니다. 이 실습은 단독 Pod만 다뤘습니다.

## 참고 문서

1. [Kubernetes 공식 문서: Resize CPU and memory resources assigned to containers](https://kubernetes.io/docs/tasks/configure-pod-container/resize-container-resources/)
2. [KEP-5419: In-Place Pod-Level Resources Resize](https://github.com/kubernetes/enhancements/issues/5419)
