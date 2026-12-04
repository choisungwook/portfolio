# manifests

| 디렉터리/파일 | 설명 |
|---|---|
| `kwok/kwok-nodeclass.yaml` | KWOK provider가 노드를 만들 때 참조하는 KWOKNodeClass |
| `repair/` | 노드 수리 실습용 dynamic NodePool, 수리 중 이동을 관찰할 Deployment와 PDB |
| `terminate-first/static-nodepool.yaml` | `replicas`와 `limits.nodes`가 같은 static NodePool. Terminate-First 수리 실습용 |
| `dra/` | EKS에서 GPU를 DRA로 요청하는 EC2NodeClass, NodePool, ResourceClaimTemplate, Pod. KWOK 실습 대상이 아님 |
