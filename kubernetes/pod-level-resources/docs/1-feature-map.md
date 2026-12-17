# 1. 기능 지도: resources가 지나는 경로

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | Pod-level resources와 in-place Pod-level resize의 전체 구조 |
| 사용 도구 | 없음 (읽는 문서) |
| 입력 | [Kubernetes v1.38 release 공지의 해당 항목](#참고-문서) |
| 작업 | 1. resources가 지나는 네 단계 이해, 2. 기능과 시나리오 연결 |
| 달성할 것 | `spec.resources`에 적은 값을 누가 읽어 무엇으로 바꾸는지 설명할 수 있는 상태 |

## container 단위 예산은 회사 카드 한도를 사람마다 쪼갠 것과 같다

팀 회식비 한도가 100만 원인데 이를 팀원 다섯 명의 카드에 20만 원씩 나눠 두면, 한 명이 30만 원을 결제해야 할 때 다른 네 명의 한도가 남아 있어도 결제가 거절됩니다. 지금까지의 `spec.containers[].resources`가 이 방식입니다. container마다 requests와 limits를 적고, kubelet은 container마다 cgroup 제한을 따로 겁니다. sidecar가 놀고 있어도 app container는 자기 limit을 넘지 못합니다.

Pod-level resources는 한도를 팀 카드 한 장에 둡니다. `spec.resources`에 Pod 전체의 CPU, 메모리, hugepages 예산을 적으면 container는 그 안에서 실제 사용량만큼 나눠 씁니다. In-place Pod-level resize는 그 팀 카드의 한도를 카드를 재발급하지 않고 바꾸는 기능입니다. Pod를 지우고 다시 만들지 않으므로 container가 재시작하지 않습니다.

두 기능 모두 Kubernetes v1.38에서 Stable이 되었고 Linux node에서 기본으로 켜져 있습니다. KEP 번호는 각각 #2837과 #5419이고 SIG Node가 주도했습니다.

## resources가 지나는 네 단계

`spec.resources`의 값은 네 컴포넌트를 차례로 지나며 각 단계에서 다른 용도로 쓰입니다. 아래 그림은 Pod 생성(실선)과 resize(점선)에서 값이 흐르는 경로입니다.

```mermaid
flowchart LR
  U["사용자<br/>kubectl apply, kubectl patch"]
  subgraph CP["Control plane"]
    A["kube-apiserver<br/>validation"]
    S["kube-scheduler<br/>node 선택"]
  end
  subgraph N["Node"]
    K["kubelet<br/>admission, cgroup 설정"]
    subgraph CG["cgroup 계층"]
      P["Pod cgroup<br/>CPU quota, memory limit"]
      C1["container cgroup: app"]
      C2["container cgroup: sidecar"]
    end
  end
  U -->|"spec.resources"| A
  A -->|"Pod request"| S
  S -->|"nodeName"| K
  K -->|"Pod limit"| P
  P --> C1
  P --> C2
  U -.->|"resize subresource"| A
  A -.->|"변경된 spec"| K
  K -.->|"status.resources"| A
```

| 단계 | 컴포넌트 | `spec.resources`로 하는 일 | 시나리오 |
| --- | --- | --- | --- |
| 1 | kube-apiserver | container 값과 Pod 값이 모순되지 않는지 검증. container request 합계가 Pod request를 넘거나 container limit이 Pod limit을 넘으면 거부 | [2](./2-pod-level-resources.md) |
| 2 | kube-scheduler | container request 합계 대신 Pod request로 node의 남은 자리를 계산 | [2](./2-pod-level-resources.md) |
| 3 | kubelet | Pod limit을 Pod cgroup에 적고, QoS class를 Pod 값으로 결정 | [2](./2-pod-level-resources.md) |
| 4 | Linux kernel (cgroup) | Pod cgroup의 제한을 하위 container cgroup 전체의 합계에 적용 | [2](./2-pod-level-resources.md) |
| resize | kube-apiserver, kubelet | `resize` subresource로 받은 새 값을 kubelet이 node 여유와 현재 사용량을 보고 cgroup에 반영 | [3](./3-in-place-pod-level-resize.md) |

## 기능과 시나리오

| 기능 | 확인하는 것 | 도구 | 시나리오 |
| --- | --- | --- | --- |
| Pod-level resources | container가 Pod 예산을 나눠 쓰는 동작, validation 규칙, container 상한과의 혼용 | `kubectl`, `scripts/pod-cgroup.sh`, `scripts/burn.sh` | [2](./2-pod-level-resources.md) |
| In-place Pod-level resize | 재시작 없는 예산 변경, `Deferred`, 메모리 limit 축소 조건 | `kubectl patch --subresource resize` | [3](./3-in-place-pod-level-resize.md) |
| 3D 자료 | 위 두 시나리오의 cgroup 계층 변화 | 브라우저 | [4](./4-3d-visualization.md) |

## 이 핸즈온이 다루지 않는 것

release 공지는 node가 `LimitedSwap`을 쓰면 swap 동작이 바뀌므로 upgrade 전에 관련 문서를 읽으라고 안내합니다. 실습 node에는 swap이 없어 이 변화는 확인하지 못했습니다. swap을 켠 node를 운영한다면 upgrade 전에 공식 문서의 swap 항목을 확인해야 합니다(확인 필요). hugepages 예산과 container의 `resizePolicy`가 Pod-level resize와 만나는 경우도 다루지 않았습니다.

## 참고 문서

1. [Kubernetes 공식 문서: Pod-level resource specification](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/#pod-level-resource-specification)
2. [KEP-2837: Pod Level Resource Specifications](https://github.com/kubernetes/enhancements/issues/2837)
3. [KEP-5419: In-Place Pod-Level Resources Resize](https://github.com/kubernetes/enhancements/issues/5419)
