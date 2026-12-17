# 0. 실습 환경 준비

실습은 kind 단일 node 클러스터에서 진행합니다. 두 기능은 v1.38부터 Linux node에서 기본으로 켜져 있어 feature gate를 따로 설정하지 않습니다.

## 환경

| 항목 | 값 |
| --- | --- |
| Kubernetes | v1.38.0 |
| kind | v0.33.0 |
| kubectl | v1.38.0 (`--subresource resize`는 v1.32 이상에서 동작) |
| cluster name | `plr` |
| node 컨테이너 | `plr-control-plane` |
| 실습 이미지 | `registry.k8s.io/e2e-test-images/busybox:1.37.0-1` |

문서의 출력은 CPU 4 core, 메모리 15GiB, cgroup v1인 Linux 호스트에서 얻었습니다. Docker Desktop이나 최근 Linux 배포판은 cgroup v2라서 [`scripts/pod-cgroup.sh`](../scripts/pod-cgroup.sh) 출력의 첫 줄이 `cgroup v2`로, `CPU_WEIGHT` 칸이 `shares=` 대신 `weight=`로 나옵니다. `CPU_LIMIT`, `MEM_LIMIT`, `CPU_USED` 칸은 스크립트가 두 버전의 파일을 같은 단위로 바꿔 출력하므로 그대로 비교할 수 있습니다.

## 실습

시작 위치는 저장소 루트입니다.

### 1. v1.38.0 node 이미지 준비

kind가 배포하는 `kindest/node` 이미지는 2026년 12월 17일 기준 v1.37.0까지만 Docker Hub에 있습니다. v1.38.0 태그가 올라오기 전에는 kind가 Kubernetes release binary를 받아 node 이미지를 만들도록 합니다.

```bash
cd kubernetes/pod-level-resources
kind build node-image --type release v1.38.0 --image kindest/node:v1.38.0
```

`docker images kindest/node`에 `v1.38.0` 태그가 보이면 다음 단계로 넘어갑니다. Docker Hub에 `kindest/node:v1.38.0`이 올라온 뒤에는 이 단계를 건너뛰어도 `kind create cluster`가 이미지를 직접 받습니다. build가 실패하는 환경은 [트러블슈팅](./troubleshooting.md)에 정리했습니다.

### 2. 클러스터 생성

[`kind.yaml`](../kind.yaml)은 방금 만든 이미지로 control plane node 하나를 띄웁니다.

```bash
kind create cluster --config kind.yaml
kubectl get nodes
```

node의 `VERSION`이 `v1.38.0`이고 `STATUS`가 `Ready`인지 확인합니다.

```text
NAME                STATUS   ROLES           AGE   VERSION
plr-control-plane   Ready    control-plane   40s   v1.38.0
```

### 3. feature gate 상태 확인

API server의 `kubernetes_feature_enabled` metric으로 두 기능이 켜져 있는지 확인합니다.

```bash
kubectl get --raw /metrics | grep -E 'kubernetes_feature_enabled\{name="(PodLevelResources|InPlacePodLevelResourcesVerticalScaling)"'
```

두 줄 모두 값이 `1`이면 켜진 상태입니다. `stage=""`는 alpha나 beta가 아닌 GA 단계를 뜻합니다.

```text
kubernetes_feature_enabled{name="InPlacePodLevelResourcesVerticalScaling",stage=""} 1
kubernetes_feature_enabled{name="PodLevelResources",stage=""} 1
```

### 4. 관측 스크립트 동작 확인

[`scripts/pod-cgroup.sh`](../scripts/pod-cgroup.sh)는 `docker exec`로 node 컨테이너에 들어가 Pod의 cgroup 디렉터리를 UID로 찾고, Pod와 container마다 CPU quota, 메모리 limit, CPU 가중치를 출력합니다. 두 번째 인자로 초를 주면 그 구간의 CPU 사용량과 throttling 횟수가 함께 나옵니다. 실습 Pod가 아직 없으므로 `kube-system`의 CoreDNS Pod로 동작만 확인합니다. static Pod(etcd, kube-apiserver 등)는 cgroup 디렉터리 이름에 API의 UID가 아닌 manifest hash를 써서 이 스크립트로 찾을 수 없습니다.

```bash
NAMESPACE=kube-system scripts/pod-cgroup.sh "$(kubectl get pod -n kube-system -l k8s-app=kube-dns -o jsonpath='{.items[0].metadata.name}')"
```

`SCOPE` 칸에 `pod`와 `coredns`가 한 줄씩 나오면 준비가 끝났습니다. CoreDNS는 container에 메모리 limit 170Mi만 적혀 있습니다. Pod-level resources가 없는 Pod에서는 kubelet이 container limit의 합계를 Pod cgroup에 적으므로 `pod` 줄에도 170Mi가 나옵니다.

```text
cgroup v1
SCOPE     CPU_LIMIT  MEM_LIMIT  CPU_WEIGHT
pod       unlimited  170Mi      shares=102
coredns   unlimited  170Mi      shares=102
```

## 정리

모든 시나리오를 마친 뒤 클러스터를 지웁니다.

```bash
kind delete cluster --name plr
```
