# 실습 환경 구축 및 정리 (Setup)

이 핸즈온은 EKS 클러스터 1개(`t4g.medium` 노드 3대), Lambda 함수, CodeBuild 프로젝트, SSM Automation runbook 2개, EventBridge rule 2개를 만듭니다. EKS control plane과 노드는 떠 있는 동안 과금되므로 실습을 마치면 정리(Down) 절차를 실행합니다. 시나리오 2~4는 EKS 없이도 읽을 수 있지만, Lambda가 클러스터 endpoint를 환경 변수로 받기 때문에 Terraform은 한 번에 전부 만듭니다.

## 사전 요구사항

- Terraform 1.11 이상
- AWS CLI v2와 `ap-northeast-2`에 리소스를 만들 수 있는 자격 증명(default 프로파일)
- `kubectl`, `helm`
- macOS 기준 `date` 명령(시나리오 2에서 `-v` 옵션을 씁니다)

## 환경 구축 (Up)

모든 명령은 저장소 루트에서 `aws/ssm/change-calendar`로 이동해 실행합니다.

```bash
cd aws/ssm/change-calendar
export AWS_REGION=ap-northeast-2
```

Terraform으로 AWS 리소스를 만듭니다. EKS 클러스터와 node group 생성에 15분 안팎이 걸립니다.

```bash
terraform -chdir=terraform init && terraform -chdir=terraform apply
```

kubeconfig를 받아 노드 3대가 `Ready`인지 확인합니다.

```bash
aws eks update-kubeconfig --name change-calendar && kubectl get nodes
```

Argo CD를 Helm chart로 설치합니다.

```bash
helm repo add argo https://argoproj.github.io/argo-helm
helm upgrade --install argocd argo/argo-cd --namespace argocd --create-namespace --version 10.20.12 --wait
```

Lambda가 쓸 RBAC과 podinfo Application 4개를 적용합니다.

```bash
kubectl apply -f manifests/rbac -f manifests/argocd-apps
```

`autosync-*` Application은 스스로 sync합니다. `manual-*` Application은 auto sync가 꺼져 있어 최초 배포를 직접 요청해야 합니다. 아래 명령은 Application의 `operation` 필드에 sync 요청을 써 넣는 방식이라 `argocd` CLI 로그인이 필요 없습니다. 이 방식은 `spec.syncPolicy.syncOptions`를 읽지 않으므로 `CreateNamespace=true`를 요청에 직접 넣습니다.

```bash
for app in manual-hpa manual-fixed; do
  kubectl -n argocd patch application "$app" --type merge -p '{"operation":{"sync":{"syncOptions":["CreateNamespace=true"]}}}'
done
```

Application 4개가 모두 `Synced`와 `Healthy`가 되면 준비가 끝납니다.

```bash
kubectl -n argocd get applications
```

## 환경 정리 (Down)

캘린더 문서와 Automation runbook이 만든 Parameter Store 값은 Terraform state 밖에 있으므로 먼저 지웁니다. 그 뒤 Terraform 리소스를 제거하면 EKS 클러스터와 함께 Argo CD와 podinfo도 사라집니다.

```bash
aws ssm delete-document --name peak-event-calendar
aws ssm delete-parameters --names /change-calendar/calendar-state /change-calendar/last-gated-change
terraform -chdir=terraform destroy
```
