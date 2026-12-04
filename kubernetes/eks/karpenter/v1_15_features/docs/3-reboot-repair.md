# 3. 재부팅 수리: 노드를 버리지 않고 제자리에서 다시 켜는 수리

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | repair policy의 `RebootNode` 액션 (AWS에서는 `RebootForRepair` gate) |
| 쓰는 도구 | kind, KWOK, Karpenter KWOK provider |
| 입력 | KWOK 노드에 주입한 `KWOKRebootRequired=True` condition |
| 작업 | 1~6: 노드 기동, 재부팅 유도, taint·condition·boot ID 관찰, 반복 재부팅 후 교체 |
| 달성할 것 | 재부팅이 taint → drain → reboot → boot ID 확인 순서로 진행되고, 24시간 안에 두 번 재부팅한 노드는 교체된다는 것을 확인 |

## 재부팅 수리란 무엇인가

v1.15의 repair policy는 condition 타입뿐 아니라 condition의 `reason`을 Go 정규식으로 구분해 액션을 고릅니다. AWS provider의 기본 정책을 보면 같은 `AcceleratedHardwareReady=False`라도 reason에 XID 63, 95 같은 일시적 오류가 있으면 `RebootNode`, XID 79(GPU가 버스에서 사라짐) 같은 치명적 오류면 `ReplaceNode`를 고릅니다. 서버 담당자가 GPU 드라이버 오류를 보고 먼저 재부팅을 시도하고, 재부팅으로 안 되면 장비를 바꾸는 판단을 정책으로 옮긴 것입니다.

| condition | reason | toleration | TGP | 액션 |
|---|---|---|---|---|
| `AcceleratedHardwareReady=False` | `XID(46\|48\|54\|62\|63\|95\|109\|110\|136\|140\|143\|155\|156\|158)` | 10분 | 5분 | `RebootNode` |
| `AcceleratedHardwareReady=False` | `XID(64\|74\|79\|119\|120)` | 10분 | 5분 | `ReplaceNode` |
| `AcceleratedHardwareReady=False` | 그 외 | 30분 | 10분 | `ReplaceNode` |

재부팅은 교체가 아닙니다. 인스턴스, 그 인스턴스가 잡고 있는 capacity reservation 슬롯, 로컬 NVMe에 받아 둔 모델 가중치가 그대로 남습니다. 대신 교체 노드를 미리 띄우지 않으므로, drain된 Pod는 다른 노드에 자리가 없으면 그동안 Pending에 머뭅니다. AWS에서는 이 액션이 alpha인 `RebootForRepair` AWS feature gate 뒤에 있고, gate가 꺼져 있으면 `RebootNode` 정책도 같은 toleration과 TGP로 교체를 합니다. KWOK provider는 자체 정책에 `RebootNode`를 직접 넣어 두었기 때문에 gate 없이 재부팅 경로를 탈 수 있습니다.

![재부팅 수리 순서](../imgs/02_reboot-sequence.png)

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| XID | NVIDIA 드라이버가 커널 로그에 남기는 GPU 오류 번호 | 실습에서는 `KWOKRebootRequired`가 대신함 |
| boot ID | 노드가 부팅할 때마다 바뀌는 `status.nodeInfo.bootID` | KWOK는 `kwok-<operation ID>`로 바꿈 |
| `karpenter.sh/rebooting` taint | 재부팅 동안 새 Pod를 막는 `NoSchedule` taint | 재부팅 중 노드에 붙음 |
| `Rebooting` condition | NodeClaim의 재부팅 진행 상태 | `RebootRequested` → `RebootIssued` → `RebootSucceeded` |

## 이 기능을 시스템이 제공해야 하는 이유

p5, p6 같은 GPU 인스턴스는 on-demand로도 원하는 AZ에서 바로 받지 못하는 경우가 흔하고, Capacity Block이나 ODCR로 잡은 슬롯은 반납하면 다시 잡는다는 보장이 없습니다. 교체 노드가 떠도 수백 GB 모델을 다시 받아 로딩하는 데 수 분이 걸립니다. 그런데 GPU 오류 중에는 XID 63(ECC 페이지 retirement·row remapping 기록)처럼 재부팅으로 다시 정상화되는 종류가 있습니다. 이런 오류마다 노드를 교체하면 귀한 용량을 반납하고 다시 받는 위험만 커집니다.

## 대안 비교

| 방식 | 인스턴스 유지 | 자동화 | 반복 장애 대응 |
|---|---|---|---|
| Karpenter `RebootNode` | 예 | condition 기반 자동 | 24시간 안에 2회 재부팅했으면 교체 |
| Karpenter `ReplaceNode` | 아니오 | 자동 | 해당 없음 |
| 사람이 SSM으로 `reboot` | 예 | 수동 | 사람이 판단 |
| EKS Auto Mode 수리 | AWS 관리 | 자동 | AWS 관리 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| Karpenter disruption controller | `RebootNode` 정책에 맞는 노드를 골라 재부팅 명령 생성 |
| Karpenter reboot controller | taint, drain, cloud provider `Reboot` 호출, boot ID 확인, taint 제거 |
| KWOK provider `Reboot` | 인스턴스 대신 노드의 `bootID`를 새 값으로 바꿈. AWS provider는 `ec2:RebootInstances` 호출 |

## 흐름

재부팅 한 번이 NodeClaim의 `Rebooting` condition reason으로 어떻게 기록되는지 나타낸 흐름입니다.

```mermaid
stateDiagram-v2
  [*] --> RebootRequested: taint 추가, drain 시작
  RebootRequested --> RebootIssued: drain 완료 또는 TGP 경과, Reboot 호출
  RebootIssued --> RebootSucceeded: 새 boot ID 확인 그리고 Ready
  RebootIssued --> RebootFailed: 20분 안에 새 boot ID 없음
  RebootRequested --> RebootFailed: 복구 불가 오류 (예: 권한 없음)
  RebootFailed --> [*]: 교체 (pre-spin 없음)
  RebootSucceeded --> [*]: taint 제거
```

## 실습

[setup.md](setup.md)를 마쳤고 [시나리오 2의 7단계](2-node-repair-voluntary.md#7-정리)로 NodeClaim이 모두 정리된 상태에서 시작합니다. 모든 명령은 workspace 루트에서 실행합니다.

### 1. 노드 6개 기동

시나리오 2와 같은 NodePool과 워크로드를 다시 씁니다. 노드 6개면 20% 차단 임계값이 2라서 노드 하나에 주는 재부팅 유도는 차단되지 않습니다.

```bash
kubectl apply -f manifests/repair/
kubectl get nodeclaims -l karpenter.sh/nodepool=repair-demo -w
```

### 2. 대상 노드의 boot ID 기록

재부팅이 실제로 일어났는지는 boot ID가 바뀌었는지로 판단합니다. KWOK 노드는 Ready가 끊기지 않으므로 boot ID 외에는 재부팅 흔적이 남지 않습니다.

```bash
TARGET=$(kubectl get nodes -l karpenter.sh/nodepool=repair-demo -o jsonpath='{.items[0].metadata.name}')
CLAIM=$(kubectl get node "${TARGET}" -o jsonpath='{.metadata.labels.kubernetes\.io/hostname}')
kubectl get node "${TARGET}" -o jsonpath='{.status.nodeInfo.bootID}'; echo
```

### 3. 재부팅 유도와 taint 관찰

`KWOKRebootRequired` 정책은 toleration 30초, TGP 1분, `RebootNode`입니다. 주입 후 30초가 지나면 노드에 taint가 붙습니다.

```bash
./scripts/inject-node-condition.sh "${TARGET}" KWOKRebootRequired
kubectl get node "${TARGET}" -w -o jsonpath='{.spec.taints}{"\n"}'
```

- `karpenter.sh/rebooting`, effect `NoSchedule` taint가 나타났다가 재부팅이 끝나면 사라져야 합니다. NodeClaim 수는 6개 그대로여야 합니다. 교체가 아니기 때문입니다.

### 4. `Rebooting` condition 전이 확인

reason이 `RebootRequested`(drain 중)에서 `RebootIssued`(재부팅 호출됨)를 거쳐 `RebootSucceeded`로 바뀌는지 봅니다. drain은 PDB를 지키며 최대 1분(TGP)이 걸립니다.

```bash
kubectl get nodeclaim "${CLAIM}" -w \
  -o jsonpath='{range .status.conditions[?(@.type=="Rebooting")]}{.reason}{" "}{.lastTransitionTime}{"\n"}{end}'
```

### 5. boot ID와 메트릭 확인

boot ID가 2단계와 다른 `kwok-...` 값이면 재부팅이 기록된 것입니다. 메트릭에서는 `karpenter_nodes_reboots_total{result="succeeded"}`와 결정 메트릭의 `decision="reboot"`가 1씩 늘어야 합니다(port-forward는 [setup.md](setup.md#karpenter-메트릭-확인)).

```bash
kubectl get node "${TARGET}" -o jsonpath='{.status.nodeInfo.bootID}'; echo
curl -s localhost:18080/metrics | grep -E 'karpenter_nodes_reboots_total|decision="reboot"'
```

drain으로 쫓겨난 Pod의 위치도 확인합니다. 교체 노드를 미리 띄우지 않으므로, 다른 노드에 자리가 없으면 그 Pod는 Pending이 되고 Karpenter가 일반 프로비저닝으로 새 노드를 띄울 수 있습니다.

```bash
kubectl get pods -l app=repair-workload -o wide
```

### 6. 반복 장애에서 교체로 넘어가는 동작 확인

KWOK heartbeat는 `KWOKRebootRequired`를 계속 다시 쓰므로, 재부팅 뒤에도 condition이 남아 다시 수리 대상이 됩니다. 실제 GPU로 치면 재부팅해도 같은 XID가 다시 나는 상황입니다. Karpenter는 같은 노드를 24시간 안에 두 번 재부팅했으면 세 번째는 교체로 바꿉니다.

```bash
kubectl get nodeclaims -l karpenter.sh/nodepool=repair-demo -w
```

- 4단계와 같은 재부팅이 한 번 더 일어난 뒤, 세 번째 수리에서는 새 NodeClaim이 먼저 생기고 `${CLAIM}`이 삭제되어야 합니다. 이 재부팅 횟수는 controller 메모리에만 있으므로, 중간에 Karpenter Pod가 재시작되면 다시 0부터 셉니다.

### 7. 정리

```bash
kubectl delete -f manifests/repair/
kubectl get nodeclaims
```

## 부록. 실무에서 얻는 것

AWS에서 재부팅을 켜려면 두 가지가 모두 필요합니다. `RebootForRepair` AWS feature gate와 controller role의 `ec2:RebootInstances` 권한입니다. 공식 CloudFormation 정책에는 이미 들어 있지만 IAM을 직접 관리한다면 `ec2:TerminateInstances`와 같은 범위로 추가해야 합니다. 권한이 없으면 재부팅은 즉시 실패하고, 이미 drain이 끝났기 때문에 pre-spin 없이 교체됩니다. 결과만 보면 노드가 바뀌었으니 문제가 없어 보이지만 Pending 시간이 생기므로, `karpenter_nodes_reboots_total{result!="succeeded"}`를 알림으로 걸어 두는 편이 좋습니다. 실패 값은 `provider_error`(권한 누락 포함), `recovery_timeout`, `invalid_request`로 나뉩니다.

재부팅 동안 drain되지 않은 Pod는 노드에 남아 재부팅 후 제자리에서 다시 시작합니다. kubelet의 `shutdownGracePeriod`가 0이 아니면 graceful node shutdown이 Pod를 종료하고 controller가 다시 만들며, `NotReady`가 300초(`NoExecute` toleration 기본값)를 넘으면 그때 eviction됩니다. GPU 노드 부팅이 5분을 넘기는 AMI라면 남겨 둔 Pod도 결국 쫓겨날 수 있다는 점을 염두에 둡니다.

## 참고 문서

1. [Repair Actions, Monitored Node Conditions (Karpenter preview 문서 소스)](https://github.com/aws/karpenter-provider-aws/blob/v1.15.3/website/content/en/preview/concepts/disruption.md)
2. [NVIDIA Xid Errors](https://docs.nvidia.com/deploy/xid-errors/index.html)
3. [KWOK provider Reboot 구현](https://github.com/kubernetes-sigs/karpenter/blob/v1.15.1/kwok/cloudprovider/cloudprovider.go)
