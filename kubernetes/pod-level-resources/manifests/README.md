# Pod-level resources manifests

## 예제 설명

| 디렉터리/파일 | 설명 |
|---|---|
| `pod-level/shared-budget-pod.yaml` | `spec.resources`로 CPU 1 core, 메모리 256Mi 예산을 정하고 container 2개가 나눠 쓰는 Pod. resize 실습의 대상 |
| `pod-level/capped-sidecar-pod.yaml` | Pod 예산 안에서 sidecar에만 container 단위 상한(CPU 200m, 메모리 64Mi)을 둔 Pod |
| `container-level/per-container-pod.yaml` | 합계는 같지만 container마다 CPU 500m, 메모리 128Mi로 나눠 적은 비교용 Pod |
| `invalid/over-budget-pod.yaml` | container request 합계(700m)가 Pod request(500m)를 넘어 API server가 거부하는 Pod |
| `invalid/over-limit-pod.yaml` | container limit(CPU 2)이 Pod limit(CPU 1)보다 커서 API server가 거부하는 Pod |
