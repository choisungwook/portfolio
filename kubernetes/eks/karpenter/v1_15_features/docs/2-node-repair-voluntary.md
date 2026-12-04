# 2. voluntary 노드 수리: 교체 노드를 먼저 띄우고 PDB를 지키는 수리

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Node Auto Repair (v1.15부터 voluntary disruption) |
| 쓰는 도구 | kind, KWOK, Karpenter KWOK provider |
| 입력 | KWOK 노드에 주입한 `KWOKUnhealthy=True` condition |
| 작업 | 1~7: 노드 6개 기동, condition 주입, 교체 순서 관찰, `do-not-repair`, 20% 차단 |
| 달성할 것 | 수리가 교체 노드 선기동 → drain → 종료 순서로 진행되고, `Unhealthy` budget과 차단 장치가 수리를 멈추는 조건을 확인 |

## 노드 수리란 무엇인가

노드 수리는 노드가 "살아는 있지만 쓸 수 없는" 상태를 감지해 Karpenter가 그 노드를 바꾸는 기능입니다. kubelet이 `Ready=False`를 보고하거나, EKS Node Monitoring Agent 같은 진단 agent가 `AcceleratedHardwareReady=False`(GPU 오류), `StorageReady=False` 같은 condition을 노드에 붙이면, Karpenter는 그 condition이 정책의 toleration 시간 이상 지속될 때 수리에 들어갑니다. Deployment controller가 죽은 Pod를 다시 만드는 것과 비슷하게, Karpenter가 고장 난 노드를 다시 만든다고 보면 됩니다.

이 기능이 다루지 않는 것도 분명히 해 둘 필요가 있습니다. Karpenter는 condition을 직접 만들지 않습니다. GPU XID 오류를 읽어 condition으로 바꾸는 일은 Node Monitoring Agent나 Node Problem Detector의 몫이고, Karpenter는 붙어 있는 condition을 읽어 정책에 맞는지 판단할 뿐입니다. agent가 없으면 kubelet이 보고하는 `Ready` 외에는 수리할 근거가 없습니다.

v1.14까지와 v1.15의 차이는 수리의 실행 방식입니다. 이전에는 별도의 health controller가 NodeClaim을 강제로 지웠고, termination timestamp를 현재 시각으로 박아 drain이 PDB를 우회했습니다. v1.15는 수리를 drift·consolidation과 같은 disruption controller로 옮겼습니다. 그래서 수리도 교체 노드를 먼저 띄우고(pre-spin), NodePool disruption budget의 `Unhealthy` reason으로 속도가 제한되며, PDB를 존중하는 drain을 거칩니다.

![v1.14 legacy 수리와 v1.15 voluntary 수리 비교](../imgs/01_repair-before-after.png)

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| repair policy | condition 타입·상태·reason별 toleration, termination grace period, 액션 묶음. cloud provider가 정의 | KWOK의 `KWOKUnhealthy` 정책: toleration 30초, TGP 45초, `ReplaceNode` |
| toleration duration | condition이 이 시간 이상 지속되어야 수리 대상이 됨 | 30초 |
| termination grace period(TGP) | 수리 drain의 상한. 정책 값과 NodeClaim의 `terminationGracePeriod` 중 짧은 쪽 | 45초 |
| pre-spin | 기존 노드를 지우기 전에 교체 노드를 먼저 띄워 Ready를 기다리는 동작 | 교체 NodeClaim이 먼저 생성됨 |
| `Unhealthy` budget | 수리로 동시에 disrupt할 수 있는 노드 수 | `repair-demo` NodePool의 `nodes: "1"` |
| 20% 차단 | NodePool 노드의 20% 초과가 condition을 보고하면 수리를 멈춤 | 노드 6개면 임계값 ceil(1.2)=2, 3개 주입 시 차단 |

## 이 기능을 시스템이 제공해야 하는 이유

GPU 노드가 XID 오류로 망가졌다고 해서 그 위의 Pod가 즉시 쓸모없어지는 것은 아닙니다. 추론 서버라면 다른 replica가 트래픽을 받는 동안 이 Pod를 PDB에 맞춰 천천히 옮겨야 하고, 그러려면 옮겨 갈 노드가 먼저 있어야 합니다. legacy 수리는 노드를 먼저 지웠기 때문에 교체 노드가 뜨는 몇 분 동안 Pod가 Pending에 머물렀고, PDB가 `minAvailable`을 지키지 못하는 순간이 생겼습니다. 같은 AMI 문제로 여러 노드가 동시에 condition을 보고하면 한꺼번에 지워 서비스 전체가 흔들릴 수도 있었습니다. 수리 판단은 Karpenter 밖에서 직접 구현할 수도 있지만, 교체 노드를 띄우고 budget을 세고 drain 순서를 맞추는 로직은 이미 disruption controller에 있으므로 그 경로를 재사용하는 편이 일관됩니다.

## 대안 비교

| 방식 | 교체 선기동 | PDB 존중 | 속도 제한 | 비고 |
|---|---|---|---|---|
| v1.15 voluntary 수리 | 예 | 예(TGP 상한) | `Unhealthy` budget, 20% 차단 | 이 시나리오 |
| v1.15 `--legacy-node-repair` | 아니오 | 아니오 | 20% 차단만 | 대규모 클러스터용 탈출구, deprecated 예정 |
| EKS Auto Mode 노드 수리 | AWS 관리 | AWS 관리 | AWS 관리 | Karpenter 설정 불가 |
| Node Problem Detector + draino 같은 직접 구현 | 직접 구현 | 직접 구현 | 직접 구현 | Karpenter의 노드 수명과 별개로 돌아 충돌 가능 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| KWOK controller | 가짜 노드의 heartbeat와 condition 유지. 주입한 `KWOKUnhealthy`를 heartbeat마다 다시 씀 |
| Karpenter disruption controller | condition을 정책과 대조해 수리 후보 선정, budget 확인, 교체 NodeClaim 생성 |
| Karpenter termination controller | 기존 노드 drain(PDB 존중, TGP 상한) 후 NodeClaim 삭제 |
| `inject-node-condition.sh` | Node Monitoring Agent 대신 condition을 노드 status에 추가 |

## 흐름

condition 주입부터 기존 노드가 사라질 때까지 Karpenter가 거치는 순서입니다.

```mermaid
sequenceDiagram
  participant U as 실습자
  participant N as Node (KWOK)
  participant K as Karpenter
  participant R as 교체 Node
  U->>N: KWOKUnhealthy=True 주입
  Note over K: toleration 30초 대기
  K->>K: Unhealthy budget, 20% 차단 확인
  K->>R: 교체 NodeClaim 생성 (pre-spin)
  R-->>K: Ready
  K->>N: taint + drain (PDB 존중, 최대 45초)
  K->>N: NodeClaim 삭제
```

## 실습

환경은 [setup.md](setup.md)의 1~8단계를 마친 상태에서 시작합니다. 모든 명령은 workspace 루트(`kubernetes/eks/karpenter/v1_15_features`)에서 실행합니다.

### 1. 수리용 NodePool과 워크로드 배포

[repair-nodepool.yaml](../manifests/repair/repair-nodepool.yaml)은 `Unhealthy` reason의 budget을 `nodes: "1"`로 두고, consolidation·drift budget은 `0`으로 막아 노드 변화가 수리에서만 일어나게 합니다. [Deployment](../manifests/repair/repair-workload-deployment.yaml)는 replica 6개를 `topologySpreadConstraints`로 노드마다 하나씩 흩어 노드 6개를 만들게 하고, [PDB](../manifests/repair/repair-workload-pdb.yaml)는 동시에 하나까지만 내려가도록 제한합니다. 노드를 6개로 맞춘 이유는 6단계의 20% 차단 때문입니다. Karpenter는 임계값을 `ceil(노드 수 × 20%)`로 올림하고, condition을 보고하는 노드가 그보다 많을 때만 수리를 멈춥니다. 노드 6개면 임계값이 2라서 1~2개 고장은 수리되고 3개부터 차단되므로, 정상 수리와 차단을 같은 NodePool에서 모두 볼 수 있습니다.

```bash
kubectl apply -f manifests/repair/
kubectl get nodeclaims -l karpenter.sh/nodepool=repair-demo -w
```

- NodeClaim 6개가 `READY=True`가 될 때까지 기다립니다. 이름과 노드 이름은 실행마다 달라집니다.

### 2. 수리 대상 노드 선택

condition을 주입할 노드 하나를 고르고, 그 노드 위의 Pod 이름도 함께 기록해 둡니다. 3단계에서 이 Pod가 어느 시점에 다른 노드로 옮겨 가는지 비교합니다.

```bash
TARGET=$(kubectl get nodes -l karpenter.sh/nodepool=repair-demo -o jsonpath='{.items[0].metadata.name}')
echo "${TARGET}"
kubectl get pods -l app=repair-workload -o wide --field-selector spec.nodeName="${TARGET}"
```

### 3. condition 주입과 교체 순서 관찰

[inject-node-condition.sh](../scripts/inject-node-condition.sh)는 노드 status의 `conditions` 배열에 `KWOKUnhealthy=True`를 추가합니다. 터미널 하나에서 NodeClaim을 watch하고, 다른 터미널에서 주입합니다.

```bash
kubectl get nodeclaims -l karpenter.sh/nodepool=repair-demo -w
```

```bash
./scripts/inject-node-condition.sh "${TARGET}" KWOKUnhealthy
```

확인할 값은 순서입니다. 주입 후 약 30초(toleration) 동안은 아무 변화가 없어야 하고, 그 뒤 새 NodeClaim이 먼저 생겨 `READY=True`가 된 다음에야 `${TARGET}`의 NodeClaim이 삭제되어야 합니다. 기존 노드가 먼저 사라지면 legacy 수리가 돌고 있는 것이므로 `--legacy-node-repair` 설정을 확인합니다.

### 4. 수리 결정 이벤트와 메트릭 확인

Karpenter는 수리를 다른 disruption과 같은 결정 메트릭에 남깁니다. [setup.md의 메트릭 확인](setup.md#karpenter-메트릭-확인)으로 port-forward를 띄운 뒤 `reason="unhealthy"` 행을 찾습니다.

```bash
curl -s localhost:18080/metrics | grep 'karpenter_voluntary_disruption_decisions_total' | grep -i unhealthy
kubectl get events -A --field-selector involvedObject.name="${TARGET}" --sort-by=.lastTimestamp
```

- `decision="replace"`, `reason="unhealthy"` 카운터가 1 늘어야 합니다. 이 메트릭의 `reason` label은 이전 버전부터 소문자였고, v1.15에서 소문자로 바뀐 것은 `karpenter_nodepool_allowed_disruptions`와 `karpenter_nodepool_nodes_consuming_budgets`입니다.

### 5. `karpenter.sh/do-not-repair`로 수리 제외

디버깅을 위해 고장 난 노드를 그대로 두고 싶을 때 쓰는 annotation입니다. `karpenter.sh/do-not-disrupt`와 별개라서 consolidation은 막지 않고 수리만 막습니다.

```bash
KEEP=$(kubectl get nodes -l karpenter.sh/nodepool=repair-demo -o jsonpath='{.items[0].metadata.name}')
kubectl annotate node "${KEEP}" karpenter.sh/do-not-repair=true
./scripts/inject-node-condition.sh "${KEEP}" KWOKUnhealthy
kubectl get events -A --field-selector involvedObject.name="${KEEP}",reason=DisruptionBlocked -w
```

- 1분이 지나도 `${KEEP}`의 NodeClaim이 그대로 있고, `DisruptionBlocked` 이벤트가 남아야 합니다.

확인이 끝나면 `${KEEP}`의 NodeClaim을 직접 지웁니다. annotation만 지우면 이미 toleration이 지난 노드라 바로 수리되어 6단계의 차단 조건이 흐트러집니다. Deployment가 남아 있으므로 Karpenter가 노드를 하나 새로 띄워 6개로 돌아옵니다.

```bash
kubectl delete nodeclaim "$(kubectl get node "${KEEP}" -o jsonpath='{.metadata.labels.kubernetes\.io/hostname}')"
kubectl get nodeclaims -l karpenter.sh/nodepool=repair-demo -w
```

### 6. 20% 차단 확인

NodeClaim이 다시 6개가 되면 노드 3개에 condition을 한꺼번에 주입합니다. 임계값 2를 넘는 3개가 condition을 보고하므로 수리가 멈춰야 합니다. 이 개수는 toleration이 지나기 전, condition이 붙는 순간부터 세므로 30초 안에 세 노드 모두 주입하면 됩니다.

```bash
for node in $(kubectl get nodes -l karpenter.sh/nodepool=repair-demo -o jsonpath='{.items[0:3].metadata.name}'); do
  ./scripts/inject-node-condition.sh "${node}" KWOKUnhealthy
done
kubectl get events -A --field-selector reason=NodeRepairBlocked -w
```

- Node, NodeClaim, NodePool에 `NodeRepairBlocked` 경고가 남고 세 노드 모두 교체되지 않아야 합니다. 상관된 장애(나쁜 AMI, AZ 장애)에서 노드를 갈아 끼워 봐야 해결되지 않는다는 판단입니다.

### 7. 정리

condition이 붙은 노드는 heartbeat마다 condition이 다시 써지므로, 수리 대상에서 빼려면 NodeClaim을 지워 새 노드로 바꾸는 편이 빠릅니다. 다음 시나리오는 별도 NodePool을 쓰므로 이 시나리오의 리소스를 모두 지웁니다.

```bash
kubectl delete -f manifests/repair/
kubectl get nodeclaims
```

- NodePool을 지우면 그 NodePool의 NodeClaim이 모두 종료됩니다. 목록이 빌 때까지 기다린 뒤 다음 시나리오로 넘어갑니다.

## 부록. 실무에서 얻는 것

수리가 disruption budget을 쓰게 되면서, 기존에 `budgets`를 `reasons` 없이 `nodes: "0"`으로 둔 NodePool은 수리도 함께 멈춥니다. 업무 시간에 consolidation을 막으려고 schedule 기반 `nodes: "0"`을 걸어 둔 경우, 그 시간대에 고장 난 노드가 수리되지 않으므로 `Underutilized`, `Empty`처럼 reason을 명시해 수리를 분리하는 편이 안전합니다. 다만 `NotReady` 노드는 `Unhealthy` budget을 소비하지 않으므로, 대량 장애 중에도 수리가 budget에 걸려 멈추지는 않습니다.

수리 drain은 PDB를 존중하지만 TGP가 상한입니다. 기본 정책은 10분(GPU XID 정책은 5분)이고, 그 시간이 지나면 PDB가 막고 있어도 Pod를 지웁니다. `karpenter.sh/do-not-disrupt` annotation도 수리 대상 선정을 막지 못합니다. 장시간 학습 Job처럼 중단이 비싼 워크로드는 `do-not-disrupt`로 보호된다고 가정하면 안 되고, 노드 단위로 `do-not-repair`를 걸거나 체크포인트 주기를 TGP보다 짧게 잡아야 합니다.

1000노드 이상 클러스터에서는 수리가 disruption controller의 한 루프 안에서 돌기 때문에 consolidation과 drift까지 느려질 수 있습니다. `--legacy-node-repair`(Helm `settings.legacyNodeRepair`)는 이전 controller로 돌아가는 탈출구지만, 재부팅·Terminate-First·`do-not-repair`·budget을 모두 잃고 deprecated 예정이므로 임시 조치로만 봐야 합니다.

## 참고 문서

1. [Node Auto Repair (Karpenter preview 문서 소스)](https://github.com/aws/karpenter-provider-aws/blob/v1.15.3/website/content/en/preview/concepts/disruption.md)
2. [KWOK provider repair policies](https://github.com/kubernetes-sigs/karpenter/blob/v1.15.1/kwok/cloudprovider/cloudprovider.go)
3. [EKS node health monitoring](https://docs.aws.amazon.com/eks/latest/userguide/node-health.html)
