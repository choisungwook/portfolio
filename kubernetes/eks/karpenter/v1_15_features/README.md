# (실습안함) Karpenter v1.15: 노드 수리가 voluntary disruption이 된 이유와 GPU-aware 프로비저닝

이 핸즈온은 문서와 실습 코드까지 준비된 상태이며, 실습 명령의 실제 출력은 아직 채우지 않았습니다.

Karpenter v1.15는 GPU 노드를 다루는 방식을 두 방향에서 바꿉니다. 하나는 노드 수리(Node Auto Repair)를 강제 삭제에서 voluntary disruption으로 옮겨 교체 노드를 먼저 띄우고 PDB를 존중하게 만든 변화이고, 다른 하나는 DRA(Dynamic Resource Allocation)의 ResourceClaim을 노드가 뜨기 전에 평가해 조건에 맞는 GPU 인스턴스를 고르는 GPU-aware 프로비저닝입니다. 노드 수리 시나리오는 AWS 없이 kind와 Karpenter KWOK provider로 재현하고, DRA 시나리오는 EKS 기준 manifest와 원리를 정리합니다.

## 문서

| 번호 | 문서 | 내용 | 실습 환경 |
|---|---|---|---|
| 0 | [setup](docs/setup.md) | kind, KWOK, Karpenter KWOK provider 설치와 정리 | kind |
| 1 | [v1.15 기능 지도](docs/1-feature-map.md) | v1.15 변경 전체, feature gate, 시나리오 연결 | - |
| 2 | [voluntary 노드 수리](docs/2-node-repair-voluntary.md) | 교체 노드 선기동, `Unhealthy` budget, `do-not-repair`, 20% 차단 | kind |
| 3 | [재부팅 수리](docs/3-reboot-repair.md) | `RebootNode` 액션, `Rebooting` condition 전이 | kind |
| 4 | [Terminate-First 수리](docs/4-terminate-first-repair.md) | 한도에 걸린 static NodePool에서 먼저 종료하고 다시 띄우는 수리 | kind |
| 5 | [DRA 기반 GPU 프로비저닝](docs/5-gpu-dra-provisioning.md) | ResourceClaim을 노드 기동 전에 평가하는 원리, EKS manifest | EKS(미실행) |

## 디렉터리

| 경로 | 내용 |
|---|---|
| `manifests/` | NodePool, 워크로드, DRA manifest. 표는 [manifests/README.md](manifests/README.md) |
| `helm/` | Karpenter KWOK, EKS DRA용 Helm values |
| `scripts/` | KWOK 노드에 condition을 주입하는 스크립트, 다이어그램 생성 스크립트 |
| `imgs/` | 다이어그램 PNG·SVG와 haru spec·프롬프트 |
