# Pod-level resources와 in-place Pod-level resize 핸즈온

Kubernetes v1.38에서 Stable이 된 두 기능을 kind 클러스터에서 실측하는 학습 가이드입니다. Pod-level resources는 container마다 적던 requests와 limits를 Pod의 `spec.resources` 한 곳에 예산으로 적는 기능이고, in-place Pod-level resize는 그 예산을 Pod를 다시 만들지 않고 바꾸는 기능입니다.

실습에서는 같은 합계를 container마다 나눠 적은 Pod와 Pod 예산으로 적은 Pod에 같은 부하를 걸어, 한쪽 container가 0.5 core에서 throttling되는 동안 다른 쪽은 1 core를 전부 쓰는 것을 cgroup 값으로 확인합니다. 이어서 실행 중인 Pod의 예산을 늘리고 줄이면서 container가 재시작하지 않는 것, node에 자리가 없으면 resize가 `Deferred`로 대기하는 것, 사용 중인 메모리보다 낮은 limit은 kubelet이 적용을 미루는 것을 관측합니다. 마지막으로 같은 과정을 three.js 3D 자료로 단계별로 재생합니다.

## 문서

처음 읽는다면 `0 → 1 → 2 → 3 → 4` 순서를 권장합니다.

| 번호 | 문서 | 내용 |
| --- | --- | --- |
| 0 | [실습 환경 준비](./docs/setup.md) | kind로 v1.38.0 클러스터 구성, feature gate 확인, 관측 스크립트 사용법 |
| 1 | [기능 지도: resources가 지나는 경로](./docs/1-feature-map.md) | `spec.resources`를 API server, scheduler, kubelet, cgroup이 각각 어떻게 쓰는지 |
| 2 | [Pod-level resources: container가 예산을 나눠 쓰는 방식](./docs/2-pod-level-resources.md) | container 단위 설정과의 CPU·메모리 비교, validation, container 상한 혼용 |
| 3 | [In-place Pod-level resize: 재시작 없이 예산 변경](./docs/3-in-place-pod-level-resize.md) | `resize` subresource, `Deferred`, 메모리 limit 축소가 미뤄지는 조건 |
| 4 | [3D 자료로 cgroup 계층 따라가기](./docs/4-3d-visualization.md) | 시나리오 2·3의 실측값을 3D 장면으로 단계별 확인 |
| - | [트러블슈팅](./docs/troubleshooting.md) | node 이미지 준비, cgroup v1 환경, 이미지 적재 문제 |

## 디렉터리

| 경로 | 내용 |
| --- | --- |
| `kind.yaml` | v1.38.0 단일 node 클러스터 `plr` |
| `manifests/` | 실습 Pod. 목록은 [manifests/README.md](./manifests/README.md) |
| `scripts/pod-cgroup.sh` | Pod와 container의 cgroup에 걸린 CPU·메모리 제한, 측정 구간의 CPU 사용량과 throttling 횟수 출력 |
| `scripts/burn.sh` | container 안에서 busy loop 2개를 정해진 시간 동안 실행 |
| `viz/index.html` | three.js 3D interactive 학습 자료. 파일 하나로 동작 |
