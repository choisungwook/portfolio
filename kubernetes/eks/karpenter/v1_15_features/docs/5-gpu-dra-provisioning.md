# 5. DRA 기반 GPU 프로비저닝: 노드가 뜨기 전에 GPU 속성으로 인스턴스를 고르는 원리

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Karpenter DRA 지원 (`settings.enableDRA`, AWS gate `DRANVIDIAGPU`·`DRAEFA`) |
| 쓰는 도구 | EKS 1.34+, Karpenter v1.15, NVIDIA DRA driver |
| 입력 | "compute capability 8.9 이상, GPU 메모리 20Gi 이상"을 CEL로 요구하는 ResourceClaimTemplate |
| 작업 | 1~5: Karpenter DRA 활성화, NodePool 배포, claim을 쓰는 Pod 배포, 고른 인스턴스 타입과 할당된 GPU 확인 |
| 달성할 것 | NodePool에 인스턴스 타입을 나열하지 않아도 Karpenter가 claim을 만족하는 가장 싼 타입(`g6.xlarge`, L4)을 고르는 이유를 이해 |

이 시나리오는 실제 GPU 인스턴스가 필요해 kind로 재현할 수 없고, 아직 실행하지 않았습니다. manifest와 절차는 v1.15 문서를 기준으로 작성했습니다.

## DRA와 Karpenter의 DRA 지원은 무엇인가

device plugin 방식에서 Pod는 `nvidia.com/gpu: 1`처럼 GPU를 개수로만 요청합니다. CPU 요청처럼 단순하지만, "어떤 GPU"인지는 말할 수 없습니다. DRA(Dynamic Resource Allocation)는 Pod가 ResourceClaim으로 장치를 설명하게 합니다. claim은 CEL로 장치 속성(모델, 아키텍처, compute capability, 메모리)을 고르고, 여러 장치가 같은 PCIe root를 공유하도록 묶고, 장치 용량의 일부만 요청할 수 있습니다. 노드에서 도는 DRA driver가 실제 장치와 속성을 ResourceSlice로 게시하고, kube-scheduler가 그 ResourceSlice에서 claim을 할당합니다. 객실 수만 말하던 호텔 예약이 "바다 쪽, 20층 이상" 같은 조건 예약으로 바뀐 것과 비슷합니다.

문제는 순서입니다. ResourceSlice는 노드가 뜨고 driver가 돌아야 생기는데, Karpenter는 노드를 띄우기 전에 인스턴스 타입을 골라야 합니다. v1.15는 이 공백을 인스턴스 타입별 장치 metadata로 메웁니다. Karpenter에는 지원 인스턴스 타입마다 NVIDIA·EFA DRA driver가 게시할 장치와 속성이 들어 있고, pending Pod의 claim을 기존 노드의 ResourceSlice와 이 metadata에 함께 대조합니다. 기존 노드로 안 되면 claim을 만족하는 가장 싼 인스턴스 타입을 띄웁니다. GPU 노드가 하나도 없는 상태에서도 동작하고, NodePool과 EC2NodeClass에 DRA 전용 설정이 필요 없습니다.

![Karpenter가 노드 기동 전에 ResourceClaim을 평가하는 흐름](../imgs/03_dra-prelaunch.png)

이 기능이 다루지 않는 범위도 있습니다. GPU를 실제로 할당하는 주체는 kube-scheduler와 DRA driver이고, Karpenter는 "이 인스턴스 타입이면 할당될 것"을 예측해 노드를 고를 뿐입니다. driver 설치도 사용자 몫입니다. 노드가 뜬 뒤에야 값이 정해지는 속성(`driverVersion`, `pcieRoot`)은 selector로 쓸 수 없고 `matchAttribute`로 "같은 값끼리"만 요구할 수 있습니다. NVIDIA ComputeDomain은 metadata가 없어 프로비저닝하지 않고, static NodePool은 Pod 시뮬레이션 없이 노드를 띄우므로 이 기능과 무관합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| ResourceClaim / ResourceClaimTemplate | Pod가 필요로 하는 장치를 설명하는 객체. Template은 Pod마다 claim을 만들어 줌 | `l4-or-newer` |
| DeviceClass | driver가 만드는 장치 분류. claim이 참조 | `gpu.nvidia.com` |
| ResourceSlice | driver가 노드의 장치와 속성을 게시하는 객체 | GPU 노드 기동 후 생성 |
| CEL selector | 장치 속성을 조건식으로 고르는 식 | `cudaComputeCapability >= 8.9`, `memory >= 20Gi` |
| DRA metadata | Karpenter에 내장된 인스턴스 타입별 장치 속성 | `g6.xlarge`: L4 1개 |

## 이 기능을 시스템이 제공해야 하는 이유

DRA 없이 "L4급 이상 GPU"를 표현하려면 NodePool requirements에 `g6`, `g6e`, `p5` 같은 인스턴스 패밀리를 나열하고, Pod에는 nodeAffinity로 GPU 모델 label을 걸어야 했습니다. 새 인스턴스 타입이 나오거나 조건이 바뀔 때마다 NodePool과 워크로드를 같이 고쳐야 하고, GPU 메모리처럼 label로 표현되지 않는 조건은 사람이 표로 관리해야 했습니다. DRA는 조건을 워크로드 쪽 claim 하나로 옮기지만, 노드가 없는 상태에서 프로비저너가 claim을 이해하지 못하면 Pod는 영원히 pending입니다. Karpenter가 claim을 직접 평가해야 DRA가 오토스케일링 환경에서 쓸모가 생깁니다.

## 대안 비교

| 방식 | 조건 표현 위치 | GPU 속성 조건 | 노드 0개에서 시작 | 비고 |
|---|---|---|---|---|
| device plugin + 인스턴스 타입 나열 | NodePool, nodeAffinity | 인스턴스 타입으로 간접 표현 | 예 | 기존 방식 |
| device plugin + NodeOverlay | NodePool, NodeOverlay | 확장 리소스 이름으로 간접 표현 | 예 | 가격·용량 보정용 |
| DRA + Cluster Autoscaler | ResourceClaim | 예 | node group 템플릿에 의존 | 노드 그룹 단위로 판단 |
| DRA + Karpenter v1.15 | ResourceClaim | 예 | 예 | 이 시나리오 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| Karpenter | pending Pod의 claim을 기존 ResourceSlice와 내장 metadata에 대조, 가장 싼 인스턴스 타입 선택 |
| NVIDIA DRA driver (kubelet plugin) | GPU 노드에서 ResourceSlice 게시, 할당된 GPU를 컨테이너에 연결 |
| kube-scheduler | ResourceSlice에서 claim 할당, Pod 배치 |
| EKS AL2023 NVIDIA AMI | NVIDIA 드라이버와 `nvidia.com/gpu.present=true` label 제공 |

## 흐름

claim을 가진 Pod가 생성되어 GPU를 할당받을 때까지의 순서입니다.

```mermaid
sequenceDiagram
  participant P as Pod + ResourceClaim
  participant K as Karpenter
  participant E as EC2
  participant D as NVIDIA DRA driver
  participant S as kube-scheduler
  P->>K: Pending (claim 미할당)
  K->>K: 기존 ResourceSlice로 불가 확인
  K->>K: 내장 metadata로 CEL 평가, 후보 타입 필터
  K->>E: 가장 싼 후보(g6.xlarge) 기동
  E-->>D: 노드 Ready, driver 기동
  D->>S: ResourceSlice 게시
  S->>P: claim 할당 후 Pod 배치
```

## 실습

EKS 1.34 이상 클러스터에 Karpenter v1.15가 설치되어 있고, [NVIDIA DRA driver 설치 가이드](https://dra-driver-nvidia-gpu.sigs.k8s.io/docs/install/)대로 driver를 `gpuResourcesEnabledOverride=true`, `resources.computeDomains.enabled=false`로 설치했다는 전제입니다. NVIDIA device plugin은 같은 노드에서 함께 돌면 같은 GPU를 두 번 나눠 줄 수 있으므로 설치하지 않습니다. 모든 명령은 workspace 루트에서 실행합니다.

### 1. Karpenter DRA 지원 활성화

[karpenter-dra-values.yaml](../helm/karpenter-dra-values.yaml)의 `settings.enableDRA: true`는 `DRANVIDIAGPU`, `DRAEFA` gate를 켜고 `settings.ignoreDRARequests`를 `false`로 바꿉니다. 이전 chart 버전은 `ignoreDRARequests` 기본값이 `true`라서 `--reuse-values`로 올리면 이전 기본값까지 재사용해 설치가 실패합니다. `--reset-then-reuse-values`를 씁니다. 이 실습은 EFA driver를 설치하지 않으므로, 실무에서는 `enableDRA` 대신 `DRANVIDIAGPU`만 켜는 편이 맞습니다. `enableDRA`는 두 driver가 모두 돈다고 가정해 EFA claim에도 노드를 띄우기 때문입니다.

```bash
helm upgrade karpenter oci://public.ecr.aws/karpenter/karpenter --version 1.15.3 \
  -n kube-system --reset-then-reuse-values -f helm/karpenter-dra-values.yaml
```

### 2. GPU NodePool과 EC2NodeClass 배포

[gpu-dra-nodepool.yaml](../manifests/dra/gpu-dra-nodepool.yaml)은 `g`, `p` 카테고리만 허용할 뿐 인스턴스 타입을 고르지 않습니다. 타입 선택은 claim에 맡깁니다. [EC2NodeClass](../manifests/dra/gpu-dra-ec2nodeclass.yaml)의 `al2023@latest` alias는 GPU 인스턴스에 NVIDIA AMI를 고르고, 이 AMI가 driver의 nodeAffinity가 보는 `nvidia.com/gpu.present=true` label을 붙입니다. 다른 AMI를 쓰면 NodePool `template.metadata.labels`에 이 label을 직접 넣어야 driver가 노드에 뜹니다. `<KarpenterNodeRole 이름>`, `<클러스터 이름>`은 환경에 맞게 바꿉니다.

```bash
kubectl apply -f manifests/dra/gpu-dra-ec2nodeclass.yaml
kubectl apply -f manifests/dra/gpu-dra-nodepool.yaml
```

### 3. claim을 쓰는 Pod 배포

[l4-or-newer-resourceclaimtemplate.yaml](../manifests/dra/l4-or-newer-resourceclaimtemplate.yaml)은 compute capability 8.9 이상, 메모리 20Gi 이상인 GPU 1개를 요구합니다. 지원 인스턴스 표에 대조하면 T4(7.5), A10G(8.6), A100(8.0)은 compute capability에서, `g6f`의 분할 L4는 메모리에서 탈락하고, L4·L40S·H100·H200·B200 계열이 남습니다. 그중 가장 싼 `g6.xlarge`가 예상 결과입니다.

```bash
kubectl apply -f manifests/dra/l4-or-newer-resourceclaimtemplate.yaml
kubectl apply -f manifests/dra/inference-pod.yaml
kubectl get nodeclaims -l karpenter.sh/nodepool=gpu-dra -w
```

- 확인할 값은 NodeClaim의 `TYPE` 열입니다. `g6.xlarge`가 아니라면 해당 AZ의 offering이나 가격 차이 때문일 수 있으므로 Karpenter 로그의 후보 타입 목록과 함께 봅니다.

### 4. ResourceSlice와 할당 확인

노드가 Ready가 되면 driver가 ResourceSlice를 게시하고, scheduler가 Pod의 claim에 그 장치를 할당합니다. claim의 `status.allocation`에 할당된 장치 이름이 들어 있어야 합니다.

```bash
kubectl get resourceslices -o wide
kubectl get resourceclaims -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.status.allocation.devices.results[*].device}{"\n"}{end}'
kubectl logs inference | head -20
```

- `nvidia-smi` 출력의 GPU 이름이 `NVIDIA L4`, 메모리가 약 23GiB면 Karpenter의 예측과 scheduler의 실제 할당이 일치한 것입니다.

### 5. 정리

GPU 인스턴스는 시간당 비용이 크므로 확인이 끝나면 바로 지웁니다. Pod를 지우면 노드가 비어 consolidation으로 사라지지만, NodePool까지 지우면 즉시 종료됩니다.

```bash
kubectl delete -f manifests/dra/inference-pod.yaml
kubectl delete -f manifests/dra/l4-or-newer-resourceclaimtemplate.yaml
kubectl delete -f manifests/dra/gpu-dra-nodepool.yaml
kubectl delete -f manifests/dra/gpu-dra-ec2nodeclass.yaml
```

## 부록. 실무에서 얻는 것

Karpenter의 DRA metadata는 지원 인스턴스 타입을 허용하는 모든 NodePool에 적용됩니다. device plugin 노드와 DRA 노드가 섞인 클러스터에서 DRA Pod가 양쪽에 스케줄될 수 있으면, Karpenter가 device plugin NodePool에 노드를 띄워 버리고 그 노드에는 ResourceSlice가 없어 Pod가 pending에 머뭅니다. NodePool마다 `example.com/device-manager: dra`처럼 장치 관리 방식을 label로 박고, driver chart와 Pod 양쪽에 같은 nodeSelector를 거는 것이 공식 권장입니다.

새 인스턴스 타입의 metadata는 Karpenter 릴리스에 묶여 있습니다. 새 GPU 인스턴스가 출시되어도 Karpenter를 올리기 전까지는 DRA claim으로 그 타입이 선택되지 않으므로, 최신 GPU를 써야 하는 팀은 Karpenter 업그레이드 주기를 GPU 출시 주기와 맞춰야 합니다. GPU time-slicing(consumable capacity의 `shares`)은 Kubernetes 1.36 이상이 필요하므로, 1.34 클러스터에서는 GPU 공유를 DRA로 풀 수 없습니다.

## 참고 문서

1. [Utilizing GPUs and EFAs with DRA (Karpenter preview 문서 소스)](https://github.com/aws/karpenter-provider-aws/blob/v1.15.3/website/content/en/preview/tasks/dra.md)
2. [Kubernetes Dynamic Resource Allocation](https://kubernetes.io/docs/concepts/scheduling-eviction/dynamic-resource-allocation/)
3. [NVIDIA DRA driver install](https://dra-driver-nvidia-gpu.sigs.k8s.io/docs/install/)
4. [EKS NVIDIA DRA driver](https://docs.aws.amazon.com/eks/latest/userguide/device-management-nvidia-dra-device-plugin.html)
