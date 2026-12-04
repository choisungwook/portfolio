# 실습 환경 구성: kind + KWOK + Karpenter KWOK provider

시나리오 2~4는 AWS 계정 없이 로컬 kind 클러스터에서 돌아갑니다. Karpenter core 저장소에는 EC2 대신 [KWOK](https://kwok.sigs.k8s.io/)으로 가짜 노드를 만드는 KWOK provider가 들어 있고, 이 provider는 v1.15부터 노드 수리 실습용 condition과 재부팅 시뮬레이션을 함께 제공합니다. 시나리오 5(DRA)는 실제 GPU 인스턴스가 필요하므로 이 환경을 쓰지 않습니다.

## 준비물

| 도구 | 버전 | 용도 |
|---|---|---|
| Docker | 최신 | kind 노드 컨테이너 실행 |
| kind | v0.30.0 | 로컬 Kubernetes 클러스터 |
| kubectl | v1.34 | 클러스터 조작 |
| helm | v3.14 이상 | Karpenter KWOK chart 설치 |
| Go | 1.26 이상 | Karpenter KWOK 이미지 빌드 |
| ko | v0.18 이상 | Go 소스를 컨테이너 이미지로 빌드해 kind에 바로 적재 |

Karpenter KWOK provider는 공개 이미지로 배포되지 않습니다. 그래서 core 저장소를 받아 `ko`로 직접 빌드하고, `KO_DOCKER_REPO=kind.local`을 주어 레지스트리 없이 kind 노드에 이미지를 넣습니다.

## 1. kind 클러스터 생성

이후 명령은 모두 저장소 루트에서 workspace로 이동한 위치를 기준으로 합니다. DRA 관련 API(`resource.k8s.io/v1`)가 있는 버전과 맞추기 위해 노드 이미지를 v1.34로 고정합니다.

```bash
cd kubernetes/eks/karpenter/v1_15_features
kind create cluster --name karpenter-v115 --image kindest/node:v1.34.0
```

## 2. Karpenter core 소스 받기

KWOK provider 코드, chart, KWOK stage 정의가 모두 core 저장소에 있으므로 이 핸즈온이 기준으로 삼은 `v1.15.1` 태그를 받습니다.

```bash
git clone --depth 1 --branch v1.15.1 https://github.com/kubernetes-sigs/karpenter ~/karpenter-core
```

## 3. 기존 노드를 Karpenter 대상에서 제외

kind control-plane 노드에 실습용 Pod가 올라가면 Karpenter가 새 노드를 만들 이유가 사라집니다. `CriticalAddonsOnly` taint를 걸어 KWOK controller와 Karpenter만 이 노드에 남게 합니다.

```bash
kubectl taint nodes karpenter-v115-control-plane CriticalAddonsOnly:NoSchedule
```

## 4. KWOK controller와 stage 설치

`install-kwok.sh`는 KWOK controller를 `kube-system`에 배포하고 `hack/kwok/stages`의 Stage를 적용합니다. 이 Stage 중 `node-heartbeat-with-lease`가 heartbeat마다 `KWOKUnhealthy`, `KWOKRebootRequired` condition을 다시 써 주기 때문에, 시나리오에서 주입한 condition이 KWOK의 상태 갱신에 덮여 사라지지 않습니다.

```bash
(cd ~/karpenter-core && ./hack/install-kwok.sh)
kubectl -n kube-system get deploy -l app=kwok-controller
```

## 5. Karpenter KWOK 이미지 빌드

`ko build`는 빌드한 이미지 참조를 표준 출력에 한 줄로 냅니다. `kind.local` 저장소를 쓰면 `KIND_CLUSTER_NAME` 클러스터에 이미지가 바로 적재되고, chart에는 저장소 부분과 `latest` 태그를 넘깁니다.

```bash
IMG=$(cd ~/karpenter-core && KO_DOCKER_REPO=kind.local KIND_CLUSTER_NAME=karpenter-v115 ko build sigs.k8s.io/karpenter/kwok)
IMG_REPO=${IMG%%:*}
echo "${IMG_REPO}"
```

## 6. Karpenter 설치

[karpenter-kwok-values.yaml](../helm/karpenter-kwok-values.yaml)은 `NodeRepair`와 `StaticCapacity` feature gate를 켭니다. 둘 다 alpha라 기본값은 꺼져 있고, 수리는 `NodeRepair`가 없으면 아예 동작하지 않으며 시나리오 4의 static NodePool은 `StaticCapacity`가 없으면 `spec.replicas`가 무시됩니다.

```bash
kubectl apply -f ~/karpenter-core/kwok/charts/crds
helm upgrade --install karpenter ~/karpenter-core/kwok/charts \
  --namespace kube-system --skip-crds \
  -f helm/karpenter-kwok-values.yaml \
  --set controller.image.repository="${IMG_REPO}" \
  --set controller.image.tag=latest
kubectl -n kube-system rollout status deploy/karpenter
```

## 7. KWOKNodeClass 생성

모든 NodePool이 참조하는 노드 클래스입니다. EC2NodeClass 자리에 들어가며 설정할 필드가 없습니다.

```bash
kubectl apply -f manifests/kwok/kwok-nodeclass.yaml
```

## 8. 설치 상태 확인

Karpenter가 읽은 feature gate는 Deployment의 `FEATURE_GATES` 환경 변수에 그대로 남습니다. `NodeRepair=true`와 `StaticCapacity=true`가 보이면 시나리오 2~3을 진행할 수 있습니다.

```bash
kubectl -n kube-system get deploy karpenter -o jsonpath='{.spec.template.spec.containers[0].env[?(@.name=="FEATURE_GATES")].value}'; echo
```

## Feature gate 변경

시나리오 4는 `TerminateFirstRepair` gate가 필요한데, KWOK chart의 `FEATURE_GATES` 템플릿에는 이 gate가 없습니다. 그래서 Deployment의 환경 변수를 직접 덮어씁니다. 이후 `helm upgrade`를 다시 하면 chart 값으로 돌아가므로 시나리오 4 직전에 실행합니다.

```bash
kubectl -n kube-system set env deploy/karpenter \
  FEATURE_GATES="StaticCapacity=true,NodeRepair=true,TerminateFirstRepair=true"
kubectl -n kube-system rollout status deploy/karpenter
```

## Karpenter 메트릭 확인

시나리오에서 보는 `karpenter_voluntary_disruption_decisions_total`, `karpenter_nodes_reboots_total`은 controller의 8080 포트에서 나옵니다. 로컬 포트는 18080으로 고정합니다.

```bash
kubectl -n kube-system port-forward deploy/karpenter 18080:8080
```

## 정리

kind 클러스터를 지우면 KWOK 노드와 Karpenter가 함께 사라집니다.

```bash
kind delete cluster --name karpenter-v115
```
