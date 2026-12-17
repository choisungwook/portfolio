# 4. 3D 자료로 cgroup 계층 따라가기

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 시나리오 2와 3에서 관측한 cgroup 값의 변화를 단계별로 3D 재생 |
| 사용 도구 | 브라우저, [`viz/index.html`](../viz/index.html) (three.js 0.170.0) |
| 입력 | 시나리오 2와 3의 실측값 |
| 작업 | 1. 자료 열기, 2. 장면 7개를 순서대로 재생 |
| 달성할 것 | "상한이 어느 cgroup에 걸려 있고, resize 요청이 spec에서 cgroup까지 어떤 순서로 내려가는가"를 그림으로 설명할 수 있는 상태 |

## 표의 숫자를 상자의 크기로 옮긴 자료

시나리오 2와 3은 `pod-cgroup.sh`의 표로 결과를 확인했습니다. 이 자료는 같은 숫자를 상자의 크기로 옮깁니다. 상자의 가로는 CPU(1 core가 5칸), 세로는 메모리(64Mi가 1칸)입니다. 오른쪽 아래 패널의 값은 애니메이션이 계산한 것이 아니라 앞 문서의 실측값입니다.

![app에만 CPU 부하를 건 장면: per-container의 app은 0.50 core 틀에서 멈추고 shared-budget의 app은 Pod 틀 전체를 채운다](../imgs/viz-cpu-share.png)

## 화면 요소 구성

| 화면 요소 | 의미 |
| --- | --- |
| 파란색 틀 | Pod cgroup의 CPU quota(가로)와 memory limit(세로) |
| 빨간색 틀 | 그 장면에서 실제로 사용량을 막는 상한. container limit이거나 Pod cgroup |
| 초록색·주황색 블록 | `app`과 `sidecar`의 사용량. 밝기가 일렁이면 부하가 걸린 상태 |
| 보라색 틀 | `spec.resources`. resize 요청 직후 kubelet이 적용하기 전의 원하는 값 |
| 바닥판 | node. 6번 장면에서는 가로가 allocatable CPU 4 core |
| 오른쪽 아래 패널 | 그 단계에 해당하는 실측 출력 |

## 실습

### 1. 자료 열기

`viz/index.html`은 HTML 파일 하나라서 브라우저로 바로 엽니다. three.js를 `cdn.jsdelivr.net`에서 불러오므로 인터넷 연결이 필요하고, 클러스터는 실행 중이지 않아도 됩니다. 시작 위치는 `kubernetes/pod-level-resources`입니다.

```bash
open viz/index.html
```

로컬 HTML 파일을 직접 열 수 없는 환경에서는 정적 서버를 띄우고 브라우저에서 `http://localhost:18080`에 접속합니다.

```bash
python3 -m http.server 18080 -d viz
```

### 2. 장면 7개 순서대로 재생

위쪽 탭에서 장면을 고르고 왼쪽 패널의 **다음 ▶**으로 단계를 넘깁니다. 키보드 좌우 화살표로도 이동합니다. 장면은 천천히 자동 회전하며, 드래그로 직접 돌리고 휠로 확대합니다. 자동 회전은 오른쪽 위의 **자동 회전 끄기**로 멈춥니다. 도형을 클릭하면 그 요소의 설명이 나옵니다. URL에 `?scene=6&step=2`를 붙이면 그 단계에서 시작합니다.

| 장면 | 내용 | 대응 문서 |
| --- | --- | --- |
| 1. 예산을 적는 두 방식 | 합계가 같은 두 Pod의 Pod cgroup과 container cgroup 비교 | [시나리오 2](./2-pod-level-resources.md) 1~2단계 |
| 2. app에만 CPU 부하 | `app`이 0.50 core에서 throttling되는 경우와 1.00 core를 쓰는 경우 | [시나리오 2](./2-pod-level-resources.md) 3단계 |
| 3. 둘 다 부하 · 상한 혼용 | 0.50씩 나누는 배분과, sidecar만 0.20 core로 격리한 배분 | [시나리오 2](./2-pod-level-resources.md) 3, 6단계 |
| 4. 메모리 160MB | container limit 128Mi에서의 exit 137과 Pod 예산 안에서의 할당 성공 | [시나리오 2](./2-pod-level-resources.md) 4단계 |
| 5. resize 확대 | spec이 먼저 바뀌고 Pod cgroup이 따라 커지는 순서, container ID 유지 | [시나리오 3](./3-in-place-pod-level-resize.md) 1~2단계 |
| 6. 자리가 없을 때 | spec이 node 밖으로 나가 `Deferred`가 되고, 다른 Pod 삭제 후 적용되는 과정 | [시나리오 3](./3-in-place-pod-level-resize.md) 4~5단계 |
| 7. 메모리 축소 | 사용량보다 낮은 limit이 미뤄지고 메모리가 풀린 뒤 적용되는 과정 | [시나리오 3](./3-in-place-pod-level-resize.md) 6단계 |

6번 장면에서는 보라색 틀이 바닥판 오른쪽 끝을 넘어갑니다. `requested 3000 + used 1950 > 4000`이라는 kubelet의 계산을 그대로 그린 것입니다.

![resize가 Deferred인 장면: 보라색 spec 틀이 node 바닥판 밖으로 나가 있다](../imgs/viz-resize-deferred.png)

7번 장면에서는 반대로 보라색 틀이 초록색 블록보다 낮아집니다. 사용 중인 160MB가 새 limit 128Mi보다 커서 kubelet이 적용을 미루는 상태입니다.

![메모리 limit 축소가 미뤄지는 장면: spec 틀이 app 사용량 블록보다 낮다](../imgs/viz-memory-shrink.png)

## 부록. 실무에서 얻는 것

- **그림에서 단순화한 부분이 있습니다.** `shared-budget`의 container cgroup에도 Pod limit과 같은 값이 걸려 있지만, 겹쳐 보이지 않도록 Pod 틀 하나만 그렸습니다. 블록의 세로(메모리 사용량)는 4번과 7번 장면에서만 실측값이고, 나머지 장면에서는 위치를 알아볼 수 있는 최소 높이입니다.
- **6번 장면의 가로는 limit이 아니라 request입니다.** kubelet이 resize를 받아들일지 정할 때 보는 값이 node의 request 여유이기 때문입니다.
