# 1. Karpenter v1.15 기능 지도

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Karpenter v1.15에서 바뀐 노드 수리와 GPU 프로비저닝 전체 |
| 쓰는 도구 | 없음(문서) |
| 입력 | v1.15 업그레이드 가이드, 기능별 문서 |
| 작업 | 기능을 문제별로 묶고 시나리오 2~5에 연결 |
| 달성할 것 | 각 기능이 어떤 문제를 풀고, 어느 feature gate로 켜며, 어느 시나리오에서 확인하는지 한눈에 파악 |

## v1.15가 풀려는 문제

GPU 노드는 일반 노드와 운영 감각이 다릅니다. 시간당 비용이 높고, 원하는 인스턴스 타입을 원하는 시점에 받지 못하는 경우가 많으며, 학습·추론 Pod는 한 번 내려가면 다시 올라오는 데 모델 로딩 시간까지 듭니다. 그런데 v1.14까지 Karpenter의 노드 수리는 condition 하나가 일정 시간 지속되면 노드를 강제로 지우고 새로 띄우는 방식이었습니다. PDB를 무시하고, 교체 노드를 먼저 띄우지 않으며, XID 63처럼 재부팅으로 풀리는 GPU 오류도 노드 교체로 처리했습니다. 프로비저닝 쪽에서는 Pod가 `nvidia.com/gpu: 1`처럼 개수만 요청할 수 있었기 때문에 "메모리 20Gi 이상, compute capability 8.9 이상"처럼 GPU의 속성을 조건으로 노드를 고르려면 NodePool requirements에 인스턴스 타입을 직접 나열해야 했습니다.

v1.15는 이 두 문제를 각각 고칩니다. 노드 수리는 drift·consolidation과 같은 voluntary disruption 경로로 옮겨 교체 노드를 먼저 띄우고 PDB와 disruption budget을 존중하게 했고, condition의 reason을 보고 교체 대신 재부팅을 고를 수 있게 했습니다. 프로비저닝은 DRA의 ResourceClaim을 노드가 뜨기 전에 평가해, 요청한 GPU 속성을 만족하는 가장 싼 인스턴스 타입을 고릅니다.

## 기능 관계

v1.15 변경을 해결하는 문제 기준으로 묶은 그림입니다. 노드 수리 쪽 기능은 앞 기능 위에 쌓이는 구조입니다.

```mermaid
flowchart LR
  subgraph etc["그 외 변경"]
    cost["karpenter.sh/disruption-cost<br/>PodDeletionCostManagement"]
    metric["메트릭 label 변경"]
  end
  subgraph provision["GPU-aware 프로비저닝"]
    dra["DRA ResourceClaim 평가<br/>enableDRA"]
  end
  subgraph repair["노드 수리 (NodeRepair)"]
    voluntary["voluntary 수리<br/>교체 선기동, Unhealthy budget"]
    reboot["재부팅 수리<br/>RebootForRepair"]
    tfirst["Terminate-First 수리<br/>TerminateFirstRepair"]
    legacy["legacy 수리<br/>--legacy-node-repair"]
    voluntary --> reboot
    voluntary --> tfirst
    voluntary -. "대체" .-> legacy
  end
```

## 기능과 시나리오

| 기능 | 해결하는 문제 | 켜는 방법 | 기본값 | 시나리오 |
|---|---|---|---|---|
| voluntary 노드 수리 | 강제 삭제로 PDB를 무시하고 Pod가 Pending에 머묾 | `NodeRepair=true` | 꺼짐(alpha) | [2](2-node-repair-voluntary.md) |
| `Unhealthy` disruption budget | 수리가 NodePool 노드를 한꺼번에 교체 | NodePool `budgets[].reasons: [Unhealthy]` | `nodes: 10%` | [2](2-node-repair-voluntary.md) |
| `karpenter.sh/do-not-repair` | 디버깅 중인 노드까지 수리됨 | Node·NodeClaim annotation | 없음 | [2](2-node-repair-voluntary.md) |
| reason별 수리 정책과 재부팅 | 재부팅으로 풀리는 GPU XID 오류까지 노드 교체 | AWS gate `RebootForRepair=true`, `ec2:RebootInstances` 권한 | 꺼짐(alpha) | [3](3-reboot-repair.md) |
| Terminate-First 수리·drift | 꽉 찬 capacity reservation, 한도에 걸린 static NodePool에서 교체 노드를 띄울 자리가 없음 | `TerminateFirstRepair`, `TerminateFirstDrift` | 꺼짐(alpha) | [4](4-terminate-first-repair.md) |
| legacy 노드 수리 | 1000노드 이상 클러스터에서 disruption controller가 느려짐 | `--legacy-node-repair` | 꺼짐 | [2 부록](2-node-repair-voluntary.md#부록-실무에서-얻는-것) |
| DRA 기반 GPU 프로비저닝 | GPU 속성으로 인스턴스 타입을 고를 수 없음 | Helm `settings.enableDRA=true` | 꺼짐(alpha) | [5](5-gpu-dra-provisioning.md) |
| `karpenter.sh/disruption-cost` | consolidation 비용 판단이 `pod-deletion-cost`와 얽힘 | Pod annotation | 없음 | 다루지 않음 |
| 메트릭 label 변경 | `reason` 대소문자, `consolidation_type` 의미 불일치 | 자동 적용(breaking) | - | 다루지 않음 |

## 시나리오 순서

시나리오는 "비싸고 귀한 GPU 노드를 함부로 버리지 않는다"는 목표에서 거꾸로 올라갑니다. 먼저 수리가 voluntary disruption이 되어 교체 노드를 먼저 띄운다는 기본 동작을 확인하고(2), 그 위에서 아예 교체하지 않고 재부팅으로 끝내는 액션(3)과 교체 노드를 띄울 자리가 없을 때 먼저 종료하는 예외 경로(4)를 봅니다. 마지막으로 처음부터 조건에 맞는 GPU 노드를 고르는 프로비저닝(5)을 다룹니다.

## 업그레이드 시 주의할 breaking change

| 변경 | 영향 |
|---|---|
| 수리가 voluntary disruption으로 바뀜 | CRD의 budget `reasons` enum에 `Unhealthy`가 추가되므로 controller와 CRD를 함께 올려야 합니다 |
| `karpenter_nodepool_allowed_disruptions` 등의 `reason` label 소문자화 | `Underutilized`로 필터하던 대시보드와 알림이 비게 됩니다 |
| `karpenter_voluntary_disruption_queue_failures_total`의 `consolidation_type` | 결정(`delete`·`replace`)이 아니라 consolidation 종류(`empty`·`single`·`multi`)를 담습니다 |
| `karpenter_cloudprovider_errors_total`의 `error` | 분류되지 않은 오류가 빈 문자열 대신 `unknown`으로 들어갑니다 |
| Bottlerocket 기본 root volume 6Gi | `blockDeviceMappings`를 직접 지정했다면 Kubernetes 1.37+ NVIDIA AMI에서 6Gi 이상으로 올려야 합니다 |

## 참고 문서

1. [Karpenter v1.15: GPU-aware provisioning, smarter node repair, and more (AWS Containers Blog)](https://aws.amazon.com/blogs/containers/karpenter-v1-15-gpu-aware-provisioning-smarter-node-repair-and-more/)
2. [Upgrading to 1.15.0+ (karpenter-provider-aws preview 문서 소스)](https://github.com/aws/karpenter-provider-aws/blob/v1.15.3/website/content/en/preview/upgrading/upgrade-guide.md)
3. [karpenter-provider-aws v1.15.0 release](https://github.com/aws/karpenter-provider-aws/releases/tag/v1.15.0)
4. [kubernetes-sigs/karpenter v1.15.0 release](https://github.com/kubernetes-sigs/karpenter/releases/tag/v1.15.0)
