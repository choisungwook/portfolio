# 4. Terminate-First 수리: 교체 노드를 띄울 자리가 없을 때의 수리

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Terminate-First Disruption (`TerminateFirstRepair` feature gate) |
| 쓰는 도구 | kind, KWOK, Karpenter KWOK provider |
| 입력 | `replicas: 6`, `limits.nodes: 6`인 static NodePool, `KWOKUnhealthy` condition |
| 작업 | 1~6: gate 없이 수리 차단 확인, gate를 켠 뒤 먼저 종료하고 다시 띄우는 순서 관찰 |
| 달성할 것 | pre-spin이 불가능한 NodePool에서 수리가 막히는 이유와, Terminate-First가 그 제약을 푸는 대가(일시적 용량 감소)를 확인 |

## Terminate-First란 무엇인가

시나리오 2의 voluntary 수리는 교체 노드를 먼저 띄웁니다. 그런데 교체 노드를 띄울 자리가 기존 노드에 묶여 있는 경우가 있습니다. 하나는 빈 슬롯이 없는 ODCR이나 Capacity Block이고, 다른 하나는 `limits.nodes`가 `replicas`와 같은 static NodePool입니다. 주차장이 꽉 찼을 때 고장 난 차를 먼저 빼야 새 차를 넣을 수 있는 것과 같습니다. v1.14까지는 이런 노드를 disrupt할 방법이 없어서 drift된 노드가 오래된 AMI로 계속 남았고, v1.15의 voluntary 수리도 gate 없이는 같은 이유로 막힙니다.

Terminate-First는 이 경우에만 순서를 바꿉니다. 기존 노드를 먼저 drain·종료하고, 종료가 끝난 뒤 비워진 자리에 교체 노드를 띄웁니다. Karpenter가 항상 이 순서를 쓰는 것은 아닙니다. dynamic NodePool이면 Pod를 다른 노드나 다른 reservation, 더 낮은 weight의 NodePool로 옮길 수 있는지 먼저 시뮬레이션하고, 그래도 안 될 때 reservation 슬롯을 비운다고 가정해 다시 시뮬레이션합니다. static NodePool이면 한도 미만일 때는 pre-spin, 한도에 걸려 있을 때만 먼저 종료합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| static NodePool | `spec.replicas`로 노드 수를 고정하는 NodePool. `StaticCapacity` gate 필요 | `static-demo`, replicas 6 |
| `limits.nodes` | NodePool이 가질 수 있는 노드 수 상한 | 6 |
| `DisruptionBlocked` | disruption 후보지만 실행할 수 없을 때 노드에 남는 이벤트 | gate 없이 수리할 때 |
| `terminate-first` | 결정 메트릭의 `decision` label 값 | gate를 켠 뒤 수리할 때 |

## 이 기능을 시스템이 제공해야 하는 이유

GPU 학습 클러스터는 Capacity Block으로 정확히 N대를 예약해 쓰는 경우가 많습니다. 그 N대 중 한 대가 망가지면, 교체 인스턴스를 같은 Block 안에 띄울 자리는 망가진 인스턴스가 반납되기 전까지 없습니다. pre-spin만 아는 수리는 이 노드를 영원히 고치지 못하고, 사람이 직접 NodeClaim을 지워야 합니다. Terminate-First는 "잠깐 N-1대로 줄더라도 고쳐서 N대로 돌아온다"는 선택을 자동화합니다.

## 대안 비교

| 방식 | 수리 가능 | 용량 감소 | 위험 |
|---|---|---|---|
| Terminate-First 끔(기본) | 아니오, `DisruptionBlocked` | 없음 | 고장 난 노드가 계속 남음 |
| Terminate-First 켬 | 예 | 교체 노드가 Ready가 될 때까지 1대 | 다른 주체가 비운 슬롯을 먼저 가져가면 복구 불가 |
| `limits.nodes`를 replicas+1로 | 예(pre-spin) | 없음 | reservation 밖 on-demand가 뜰 수 있음 |
| 사람이 NodeClaim 삭제 | 예 | 1대 | 사람이 감지해야 함 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| Karpenter disruption controller | pre-spin 가능 여부 판단, 불가하면 terminate-first 명령 생성 |
| Karpenter termination controller | drain(PDB, TGP) 후 노드 종료 |
| Karpenter static provisioning | NodePool 노드 수를 `replicas`로 되돌림 |

## 흐름

한도에 걸린 static NodePool에서 gate 설정에 따라 수리가 어떻게 달라지는지 나타낸 흐름입니다.

```mermaid
flowchart TD
  A["노드 condition이 toleration 초과"] --> B{"limits.nodes 미만?"}
  B -- "예" --> C["교체 노드 pre-spin 후 기존 노드 종료"]
  B -- "아니오" --> D{"TerminateFirstRepair?"}
  D -- "꺼짐" --> E["DisruptionBlocked, 노드 유지"]
  D -- "켜짐" --> F["기존 노드 drain, 종료"]
  F --> G["replicas까지 교체 노드 생성"]
```

## 실습

[setup.md](setup.md)를 마쳤고 이전 시나리오의 NodeClaim이 모두 정리된 상태에서 시작합니다. 1~3단계는 `TerminateFirstRepair` 없이, 4단계부터는 켜고 진행합니다.

### 1. 한도에 걸린 static NodePool 생성

[static-nodepool.yaml](../manifests/terminate-first/static-nodepool.yaml)은 `replicas`와 `limits.nodes`를 모두 6으로 둡니다. static NodePool은 Pod 수요와 상관없이 노드를 유지하므로 워크로드를 배포하지 않아도 노드 6개가 뜹니다.

```bash
kubectl apply -f manifests/terminate-first/static-nodepool.yaml
kubectl get nodeclaims -l karpenter.sh/nodepool=static-demo -w
```

### 2. gate 없이 condition 주입

시나리오 2와 같은 `KWOKUnhealthy`를 주입합니다. 노드 6개의 차단 임계값은 2이므로 1개는 차단되지 않습니다.

```bash
TARGET=$(kubectl get nodes -l karpenter.sh/nodepool=static-demo -o jsonpath='{.items[0].metadata.name}')
./scripts/inject-node-condition.sh "${TARGET}" KWOKUnhealthy
```

### 3. 수리 차단 확인

toleration 30초가 지나도 NodeClaim 수가 6에서 바뀌지 않고, 노드에 `DisruptionBlocked` 이벤트가 남아야 합니다. 교체 노드를 띄우면 7대가 되어 `limits.nodes`를 넘기 때문입니다.

```bash
kubectl get events -A --field-selector involvedObject.name="${TARGET}",reason=DisruptionBlocked -w
```

### 4. `TerminateFirstRepair` 켜기

[setup.md의 Feature gate 변경](setup.md#feature-gate-변경)대로 Deployment 환경 변수를 덮어씁니다. Karpenter Pod가 재시작되어도 노드에 주입한 condition은 남아 있으므로 다시 주입할 필요가 없습니다.

```bash
kubectl -n kube-system set env deploy/karpenter \
  FEATURE_GATES="StaticCapacity=true,NodeRepair=true,TerminateFirstRepair=true"
kubectl -n kube-system rollout status deploy/karpenter
```

### 5. 먼저 종료하고 다시 띄우는 순서 관찰

이번에는 시나리오 2와 순서가 반대여야 합니다. `${TARGET}`의 NodeClaim이 먼저 삭제되어 5개가 되고, 종료가 끝난 뒤 새 NodeClaim이 생겨 6개로 돌아옵니다.

```bash
kubectl get nodeclaims -l karpenter.sh/nodepool=static-demo -w
curl -s localhost:18080/metrics | grep 'decision="terminate-first"'
```

- 결정 메트릭의 `decision="terminate-first"`, `reason="unhealthy"` 카운터가 1이어야 합니다(port-forward는 [setup.md](setup.md#karpenter-메트릭-확인)). 5개로 줄어 있던 시간이 이 방식의 대가인 용량 감소 구간입니다.

### 6. 정리

static NodePool을 지우면 노드 6개가 모두 종료됩니다. feature gate는 chart 값으로 되돌립니다.

```bash
kubectl delete -f manifests/terminate-first/static-nodepool.yaml
helm upgrade karpenter ~/karpenter-core/kwok/charts -n kube-system --skip-crds --reuse-values
```

## 부록. 실무에서 얻는 것

Terminate-First는 Karpenter가 비운 슬롯에 다시 들어갈 수 있다고 가정합니다. 같은 reservation에 Auto Scaling group, 다른 Karpenter 설치, 수동 실행이 함께 들어가면 비운 슬롯을 그쪽이 먼저 가져갈 수 있고, `open` 매칭 ODCR이면 계정 안의 아무 인스턴스나 그 슬롯을 쓸 수 있습니다. 그러면 drain된 Pod는 reservation에 자리가 날 때까지 기한 없이 Pending에 머뭅니다. reservation을 이 Karpenter만 쓴다는 확신이 없으면 켜지 않는 편이 안전하고, 켠다면 `targeted` 매칭 reservation과 NodePool disruption budget으로 동시에 비우는 노드 수를 1로 묶어 둡니다.

drift에도 같은 이유로 `TerminateFirstDrift`가 따로 있습니다. AMI 업데이트로 drift가 생겼을 때 Capacity Block 노드가 옛 AMI에 머무는 문제를 풀지만, drift는 고장이 아니라 계획된 교체라서 용량 감소를 감수할 이유가 수리보다 약합니다. 수리만 켜고 drift는 maintenance window에 사람이 처리하는 조합도 합리적인 선택입니다.

## 참고 문서

1. [Terminate-First Disruption (Karpenter preview 문서 소스)](https://github.com/aws/karpenter-provider-aws/blob/v1.15.3/website/content/en/preview/concepts/disruption.md)
2. [NodePool spec.replicas (Karpenter preview 문서 소스)](https://github.com/aws/karpenter-provider-aws/blob/v1.15.3/website/content/en/preview/concepts/nodepools.md)
