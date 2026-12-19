# manifests

모든 파일은 사람이 `kubectl apply`로 직접 적용합니다. Argo CD가 관리하는 것은 Application이 가리키는 podinfo Helm chart의 리소스이며, 이 디렉터리 자체는 Argo CD가 읽지 않습니다.

| 디렉터리/파일 | 설명 |
|---|---|
| `rbac/` | Lambda role이 매핑되는 `calendar-prescaler` group에 HPA patch와 Deployment scale patch만 허용하는 ClusterRole과 ClusterRoleBinding |
| `argocd-apps/` | podinfo Application 4개. `autosync-*`는 auto sync와 selfHeal을 켜고, `manual-*`는 auto sync를 끈 상태 |
| `argocd-apps-ignore/` | `autosync-*` Application에 `ignoreDifferences`와 `RespectIgnoreDifferences=true`를 더한 버전. 같은 이름으로 덮어써서 적용 |
