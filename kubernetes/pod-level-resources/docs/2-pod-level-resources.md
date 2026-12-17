# 2. Pod-level resources: container가 예산을 나눠 쓰는 방식

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | Pod-level resources (`spec.resources`) |
| 사용 도구 | `kubectl`, [`scripts/pod-cgroup.sh`](../scripts/pod-cgroup.sh), [`scripts/burn.sh`](../scripts/burn.sh) |
| 입력 | [`manifests/pod-level/`](../manifests/pod-level/), [`manifests/container-level/`](../manifests/container-level/), [`manifests/invalid/`](../manifests/invalid/) |
| 작업 | 1. 두 Pod 배포, 2. cgroup 값 비교, 3. CPU 부하 비교, 4. 메모리 비교, 5. validation 확인, 6. container 상한 혼용 |
| 달성할 것 | 합계가 같은 두 설정에서 container가 쓸 수 있는 CPU와 메모리가 왜 다른지 cgroup 값으로 설명할 수 있는 상태 |

환경은 [실습 환경 준비](./setup.md)에서 만든 `plr` 클러스터를 씁니다.

## Pod-level resources는 Pod cgroup에 직접 적는 예산이다

Pod를 만들면 kubelet은 Pod마다 cgroup 디렉터리를 하나 만들고 그 아래에 container마다 cgroup을 둡니다. Linux kernel은 상위 cgroup의 제한을 하위 cgroup 전체의 합계에 적용합니다. 이 계층은 예전부터 있었지만, 사용자는 container 값만 적을 수 있었고 Pod cgroup의 값은 kubelet이 container 값을 더해 채웠습니다.

Pod-level resources는 Pod cgroup의 값을 사용자가 `spec.resources`로 직접 정하게 합니다. container에 limit을 적지 않으면 container cgroup에는 Pod limit과 같은 값이 걸리므로, 실제 상한은 Pod cgroup 하나가 됩니다. 한 container가 쓰지 않은 몫은 다른 container가 씁니다.

이 기능이 바꾸지 않는 것도 있습니다. container 사이의 격리가 사라지므로 한 container의 memory leak이 Pod 예산을 다 쓰면 같은 Pod의 다른 container도 함께 OOM 대상이 됩니다. 격리가 필요한 container에는 `spec.resources`와 함께 container 단위 limit을 적을 수 있고, 이 혼용은 6단계에서 확인합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| Pod-level resources | Pod의 `spec.resources`에 적는 requests와 limits. CPU, 메모리, hugepages를 지원 | `shared-budget`의 requests `500m`/`128Mi`, limits `1`/`256Mi` |
| container-level resources | `spec.containers[].resources`에 적는 기존 방식 | `per-container`의 container마다 limits `500m`/`128Mi` |
| Pod cgroup | kubelet이 Pod마다 만드는 cgroup. 하위 container cgroup의 합계를 제한 | `pod-cgroup.sh` 출력의 `pod` 줄 |
| CPU quota | cgroup이 한 period(100ms) 동안 쓸 수 있는 CPU 시간. limit에서 계산 | `CPU_LIMIT` 칸의 `1.00 core` |
| throttling | quota를 다 쓴 cgroup의 process를 다음 period까지 멈추는 kernel 동작 | `THROTTLED` 칸의 `+80` |

## container 단위 설정만으로는 남는 자원을 옮길 수 없다

sidecar가 붙은 Pod에서 container마다 limit을 정하려면 container별 최대 사용량을 각각 알아야 합니다. app은 요청이 몰릴 때 CPU를 쓰고 log 수집 sidecar는 로그가 쏟아질 때 CPU를 쓰는 식으로 최대 시점이 서로 다르면, 각자의 최댓값을 더한 합계는 Pod가 실제로 쓰는 최댓값보다 커집니다. 합계를 줄이려고 container limit을 낮추면 3단계에서 보듯 Pod 전체로는 CPU가 남는데도 한 container가 throttling됩니다.

limit을 아예 적지 않는 방법도 있지만, 그러면 Pod가 node의 자원을 제한 없이 쓸 수 있고 requests와 limits가 같아야 하는 Guaranteed QoS도 받을 수 없습니다. Pod-level resources는 Pod 전체의 상한을 유지하면서 container 사이의 배분만 실제 사용량에 맡깁니다.

| 방식 | Pod 전체 상한 | container 사이 자원 이동 | container 격리 | 적어야 하는 값 |
| --- | --- | --- | --- | --- |
| container-level만 | container limit의 합계 | 불가 | 있음 | container 수 × 4 |
| limit 없음 | 없음 (node 전체) | 가능 | 없음 | 없음 |
| Pod-level만 | `spec.resources.limits` | 가능 | 없음 | 4 |
| Pod-level + 일부 container limit | `spec.resources.limits` | 상한을 둔 container 밖에서 가능 | 상한을 둔 container에만 있음 | 4 + 필요한 container만 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| kube-apiserver | Pod 값과 container 값의 모순을 검증하고, Pod 값으로 `status.qosClass`를 계산 |
| kube-scheduler | Pod request(`500m`, `128Mi`)로 node의 남은 자리를 계산 |
| kubelet | Pod limit을 Pod cgroup에, container limit(없으면 Pod limit)을 container cgroup에 기록 |
| Linux kernel | Pod cgroup의 CPU quota와 memory limit을 하위 cgroup 전체에 적용 |
| `pod-cgroup.sh` | node 안의 cgroup 파일을 읽어 위 값을 출력 |

## 흐름

두 Pod의 cgroup 계층에 걸리는 값을 나란히 놓은 그림입니다. 굵은 테두리가 실제로 사용량을 막는 상한입니다.

```mermaid
flowchart TB
  subgraph A["per-container (container-level)"]
    AP["Pod cgroup<br/>CPU 1.00, 256Mi<br/>kubelet이 합계로 계산"]
    AA["app<br/>CPU 0.50, 128Mi"]
    AS["sidecar<br/>CPU 0.50, 128Mi"]
    AP --> AA
    AP --> AS
  end
  subgraph B["shared-budget (Pod-level)"]
    BP["Pod cgroup<br/>CPU 1.00, 256Mi<br/>spec.resources.limits"]
    BA["app<br/>CPU 1.00, 256Mi"]
    BS["sidecar<br/>CPU 1.00, 256Mi"]
    BP --> BA
    BP --> BS
  end
  style AA stroke-width:4px
  style AS stroke-width:4px
  style BP stroke-width:4px
```

## 실습

시작 위치는 `kubernetes/pod-level-resources`입니다.

### 1. 합계가 같은 두 Pod 배포

[`shared-budget`](../manifests/pod-level/shared-budget-pod.yaml)은 `spec.resources`에 예산을 적고 container에는 아무것도 적지 않습니다. [`per-container`](../manifests/container-level/per-container-pod.yaml)는 같은 합계를 container 두 개에 절반씩 적습니다.

```bash
kubectl apply -f manifests/pod-level/shared-budget-pod.yaml -f manifests/container-level/per-container-pod.yaml
kubectl wait --for=condition=Ready pod/shared-budget pod/per-container --timeout=90s
kubectl get pod shared-budget per-container -o custom-columns=NAME:.metadata.name,QOS:.status.qosClass,POD_REQ:.spec.resources.requests,POD_LIM:.spec.resources.limits
```

`per-container`의 `spec.resources`는 비어 있습니다. 두 Pod 모두 requests가 limits보다 작아 QoS class는 `Burstable`입니다. `spec.resources`의 requests와 limits를 같게 적으면 container에 값이 없어도 `Guaranteed`가 됩니다.

```text
NAME            QOS         POD_REQ                      POD_LIM
shared-budget   Burstable   map[cpu:500m memory:128Mi]   map[cpu:1 memory:256Mi]
per-container   Burstable   <none>                       <none>
```

scheduler가 두 Pod를 같은 크기로 계산하는지는 node의 할당 내역에서 확인합니다.

```bash
kubectl describe node plr-control-plane | grep -E "shared-budget|per-container"
```

두 Pod 모두 CPU request 500m, limit 1, 메모리 request 128Mi, limit 256Mi로 잡힙니다.

```text
  default                     per-container                                500m (12%)    1 (25%)     128Mi (0%)       256Mi (1%)     31s
  default                     shared-budget                                500m (12%)    1 (25%)     128Mi (0%)       256Mi (1%)     31s
```

### 2. cgroup에 걸린 값 비교

API에서는 같아 보이는 두 Pod가 node에서는 다르게 설정됩니다.

```bash
scripts/pod-cgroup.sh shared-budget
scripts/pod-cgroup.sh per-container
```

`pod` 줄은 두 Pod가 같습니다. 차이는 container 줄입니다. `shared-budget`의 container에는 Pod limit과 같은 1.00 core, 256Mi가 걸려 container 자체의 상한이 없는 셈이고, `per-container`의 container에는 0.50 core, 128Mi가 걸립니다.

```text
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT
pod       1.00 core  256Mi      shares=512
app       1.00 core  256Mi      shares=1024
sidecar   1.00 core  256Mi      shares=1024
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT
pod       1.00 core  256Mi      shares=512
app       0.50 core  128Mi      shares=256
sidecar   0.50 core  128Mi      shares=256
```

`CPU_WEIGHT`의 `pod` 줄 512는 request 500m에서 나온 값(1 core가 1024)입니다. node의 CPU가 모자랄 때 Pod끼리 CPU를 나누는 비율이며 두 Pod가 같습니다.

### 3. app container에만 CPU 부하를 걸어 사용량 비교

[`scripts/burn.sh`](../scripts/burn.sh)는 container 안에서 busy loop 2개를 돌려 2 core 분량을 요구합니다. 두 Pod의 `app`에만 30초 동안 부하를 걸고, 8초 구간의 사용량을 잽니다. 측정 두 번이 부하 구간 안에서 끝나도록 부하 시간을 넉넉히 잡습니다.

```bash
scripts/burn.sh shared-budget app 30
scripts/burn.sh per-container app 30
sleep 2
scripts/pod-cgroup.sh shared-budget 8
scripts/pod-cgroup.sh per-container 8
```

`shared-budget`의 `app`은 sidecar가 쓰지 않는 몫까지 합쳐 1.00 core를 씁니다. `per-container`의 `app`은 Pod 전체로 0.50 core가 남아 있는데도 0.50 core에서 80회 throttling됩니다.

```text
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT    CPU_USED   THROTTLED
pod       1.00 core  256Mi      shares=512    1.00 core  +80
app       1.00 core  256Mi      shares=1024   1.00 core  +81
sidecar   1.00 core  256Mi      shares=1024   0.00 core  +0
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT    CPU_USED   THROTTLED
pod       1.00 core  256Mi      shares=512    0.50 core  +0
app       0.50 core  128Mi      shares=256    0.50 core  +80
sidecar   0.50 core  128Mi      shares=256    0.00 core  +0
```

throttling이 걸리는 위치도 다릅니다. `per-container`는 `app` cgroup에서만 걸리고 `pod` 줄은 `+0`입니다. `shared-budget`은 `pod` 줄에서 걸립니다. 상한이 Pod cgroup으로 옮겨졌다는 뜻입니다. `app` 줄에도 `+81`이 찍힌 것은 container cgroup에 Pod limit과 같은 1.00 core quota가 걸려 있고, `app` 혼자 그 양을 다 썼기 때문입니다.

부하가 끝나기를 30초쯤 기다린 뒤, 이번에는 `shared-budget`의 두 container에 동시에 부하를 겁니다.

```bash
scripts/burn.sh shared-budget app 20
scripts/burn.sh shared-budget sidecar 20
sleep 2
scripts/pod-cgroup.sh shared-budget 10
```

두 container가 2 core씩 요구하지만 Pod cgroup이 합계를 1.00 core로 막고, 가중치가 같은 두 container는 0.50 core씩 나눠 씁니다. throttling은 `pod` 줄에만 기록됩니다.

```text
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT    CPU_USED   THROTTLED
pod       1.00 core  256Mi      shares=512    1.00 core  +100
app       1.00 core  256Mi      shares=1024   0.50 core  +0
sidecar   1.00 core  256Mi      shares=1024   0.50 core  +0
```

### 4. app container에서 메모리 160MB 할당

메모리도 같은 방식으로 나뉘는지 확인합니다. `awk`로 160MB 문자열을 만들어 두 Pod의 `app`에서 한 번씩 할당합니다.

```bash
kubectl exec shared-budget -c app -- awk 'BEGIN{s=sprintf("%160000000s","");print "allocated", length(s)/1000000 "MB"}'
kubectl exec per-container -c app -- awk 'BEGIN{s=sprintf("%160000000s","");print "allocated", length(s)/1000000 "MB"}'
```

`shared-budget`에서는 Pod 예산 256Mi 안이라 할당이 끝납니다. `per-container`에서는 `app`의 limit 128Mi를 넘어 kernel이 process를 종료하고 exit code 137(SIGKILL)이 돌아옵니다.

```text
allocated 160MB
command terminated with exit code 137
```

### 5. Pod 값과 container 값이 모순되는 manifest 적용

`spec.resources`와 container 값을 함께 적을 때 API server가 지키게 하는 규칙을 확인합니다. [`over-budget`](../manifests/invalid/over-budget-pod.yaml)은 container CPU request 합계가 700m인데 Pod request가 500m입니다.

```bash
kubectl apply -f manifests/invalid/over-budget-pod.yaml
```

Pod request는 container request 합계보다 크거나 같아야 합니다.

```text
The Pod "over-budget" is invalid: spec.resources.requests[cpu]: Invalid value: "500m": must be greater than or equal to aggregate container requests of 700m
```

[`over-limit`](../manifests/invalid/over-limit-pod.yaml)은 container CPU limit 2가 Pod limit 1보다 큽니다.

```bash
kubectl apply -f manifests/invalid/over-limit-pod.yaml
```

오류가 두 개 나옵니다. 두 번째가 의도한 규칙(container limit은 Pod limit 이하)이고, 첫 번째는 container에 limit만 적으면 request가 limit과 같은 값으로 채워지기 때문에 request 합계 2가 Pod request 500m을 넘어서 생긴 것입니다.

```text
The Pod "over-limit" is invalid: 
* spec.resources.requests[cpu]: Invalid value: "500m": must be greater than or equal to aggregate container requests of 2
* spec.resources.containers[0][cpu].limits: Invalid value: "2": must be less than or equal to pod limits of 1
```

### 6. sidecar에만 container 상한을 둔 Pod 배포

[`capped-sidecar`](../manifests/pod-level/capped-sidecar-pod.yaml)는 Pod 예산은 그대로 두고 `sidecar`에만 CPU 200m, 메모리 64Mi의 limit을 적습니다. 두 container에 동시에 부하를 걸어 배분을 확인합니다.

```bash
kubectl apply -f manifests/pod-level/capped-sidecar-pod.yaml
kubectl wait --for=condition=Ready pod/capped-sidecar --timeout=60s
scripts/burn.sh capped-sidecar app 15
scripts/burn.sh capped-sidecar sidecar 15
sleep 2
scripts/pod-cgroup.sh capped-sidecar 8
```

`sidecar`는 자기 limit인 0.20 core에서 throttling되고, `app`은 나머지 0.80 core를 씁니다. 3단계에서 두 container가 0.50씩 나누던 것과 비교하면, 상한을 둔 container만 격리되고 남는 예산은 여전히 공유됩니다.

```text
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT    CPU_USED   THROTTLED
pod       1.00 core  256Mi      shares=512    1.00 core  +80
app       1.00 core  256Mi      shares=1024   0.80 core  +0
sidecar   0.20 core  64Mi       shares=102    0.20 core  +80
```

세 Pod는 [시나리오 3](./3-in-place-pod-level-resize.md)에서 그대로 쓰므로 지우지 않습니다.

## 부록. 실무에서 얻는 것

- **throttling 지표를 보는 위치가 바뀝니다.** 여러 container가 예산을 두고 경쟁하면 throttling은 Pod cgroup에만 기록됩니다(3단계 두 번째 출력의 `pod +100`, container `+0`). 한 container가 혼자 Pod quota를 다 쓸 때만 그 container cgroup에도 기록됩니다(3단계 첫 출력의 `app +81`). container 단위 `nr_throttled`만 보는 대시보드에서는 경쟁 중인 Pod가 throttling 없이 느린 것처럼 보일 수 있습니다.
- **OOM의 범위가 Pod로 넓어집니다.** container limit이 없으면 한 container가 Pod 예산을 다 쓸 수 있습니다. memory leak 가능성이 있는 container와 중요한 container가 같은 Pod에 있으면 6단계처럼 일부 container에 limit을 따로 둘지 판단해야 합니다.
- **container에 limit만 적으면 request가 따라 올라갑니다.** 5단계의 첫 번째 오류가 이 경우입니다. Pod-level resources와 container limit을 함께 쓸 때는 container request도 명시해야 합계 계산이 예상과 맞습니다.
- **LimitRange, ResourceQuota, VPA 같은 주변 도구가 `spec.resources`를 어떻게 계산하는지는 이 실습에서 확인하지 않았습니다.** 도입 전에 쓰는 도구별로 확인이 필요합니다(확인 필요).

## 참고 문서

1. [Kubernetes 공식 문서: Assign Pod-level CPU and memory resources](https://kubernetes.io/docs/tasks/configure-pod-container/assign-pod-level-resources/)
2. [KEP-2837: Pod Level Resource Specifications](https://github.com/kubernetes/enhancements/issues/2837)
