# 시나리오 6~9. Terraform·Lambda 실습 환경

[Docker 환경 준비](setup.md)를 참고해 AWS CLI와 Docker를 설치합니다. Terraform 1.11 이상과 `jq`도 필요합니다. macOS에서는 emulator가 Docker 컨테이너에서 동작하고, Terraform과 AWS CLI는 호스트에서 loopback 포트로 연결합니다.

## Docker 실행

`aws/aws-emulator`에서 다음 명령을 실행합니다. 9297 포트가 이미 사용 중이면 먼저 `export EMULATOR_PORT=19398`을 실행합니다. Intel Mac에서는 [Dockerfile의 RPM 아키텍처](setup.md#이미지-빌드)를 확인합니다.

```bash
make up
source emulator.env
for attempt in {1..30}; do
  curl -fs --cacert "$AWS_CA_BUNDLE" "$AWS_ENDPOINT_URL/__admin/health" && break
  sleep 1
done
aws sts get-caller-identity --query Account --output text
export TF_VAR_emulator_endpoint="$AWS_ENDPOINT_URL"
```

계정 ID는 `000000000000`이어야 합니다. 로컬 provider는 emulator의 자격 증명과 CA 파일을 사용하고, 이 계정 ID만 허용합니다. CI에서 호스트를 공유하는 작업에는 `EMULATOR_PORT`, `COMPOSE_PROJECT_NAME`, `EMULATOR_STATE_DIR`와 체크아웃을 각각 지정합니다. [Terraform AWS endpoint 설정](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/guides/custom-service-endpoints)

## Terraform 실행 디렉터리

| 경로 | 용도 |
|---|---|
| [terraform/local](../terraform/local/) | DynamoDB·Lambda·IAM을 로컬 HTTPS API로 만들어 통합 테스트 |
| [terraform/aws](../terraform/aws/) | 같은 모듈을 실제 AWS 서울 리전의 기본 endpoint로 실행. 계정 ID 입력 필수 |
| [terraform/modules/workload](../terraform/modules/workload/) | 두 실행 디렉터리가 공유하는 DynamoDB·Lambda·IAM |
| [terraform/local/web](../terraform/local/web/) | 로컬 CloudFront·S3 추가 실습. 자체 state 사용 |
| [terraform/local/order-total](../terraform/local/order-total/) | 시나리오 9의 Terraform 배포 검증. 자체 state 사용 |

각 실행 디렉터리는 별도 로컬 state를 갖습니다. 실제 AWS 디렉터리에서는 emulator 환경 변수가 없는 새 셸과 실제 AWS 계정 입력이 필요합니다. 실습 검증에서는 해당 디렉터리에 `terraform init -backend=false`와 `terraform validate`를 실행했습니다.

## DynamoDB·Lambda 생성

Docker를 시작한 셸에서 Terraform으로 실습 리소스를 만듭니다.

```bash
terraform -chdir=terraform/local init
terraform -chdir=terraform/local validate
terraform -chdir=terraform/local apply
```

[DynamoDB와 Lambda 실습](6-local-integration.md)을 마친 뒤 로컬 리소스를 삭제합니다. [CloudFront와 S3 실습](7-emulator-infrastructure.md)도 할 경우 컨테이너는 이어서 사용합니다.

```bash
terraform -chdir=terraform/local destroy
```

## Lambda 실습 도구 (시나리오 8·9)

[uv](https://docs.astral.sh/uv/)가 있으면 검사 스크립트와 SAM CLI를 따로 설치하지 않아도 됩니다. [probes/lambda_check.py](../probes/lambda_check.py)는 PEP 723 머리에 boto3 의존성을 적어 두어 `uv run`이 임시 환경을 만들고, SAM CLI는 `uvx --from aws-sam-cli sam`으로 실행합니다. 처음 실행할 때만 패키지를 내려받습니다.

설치된 도구 버전을 확인하는 명령입니다. 검증에는 SAM CLI 1.174.1을 썼습니다.

```bash
uv --version
uvx --from aws-sam-cli sam --version
python3.12 --version
```

`sam build`는 템플릿의 `Runtime: python3.12`와 같은 버전의 Python을 PATH에서 찾습니다. 없으면 `brew install python@3.12`로 설치하거나 `sam build --use-container`로 Docker 빌드 이미지를 씁니다.

## 지원 범위 확인

[AWS 공식 Fidelity 가이드](https://docs.aws.amazon.com/emulator/latest/userguide/fidelity.html)는 서비스별 점수와 미구현 operation의 `501 NotImplemented`를 설명합니다. 설치 버전의 [릴리스](https://github.com/aws/aws-emulator/releases)에서 `scores.json.gz`를 보고, [Evaluation Suite](https://github.com/aws/aws-emulator-evaluation-suite)의 `manifest.jsonl`에서 필요한 API 조합을 찾을 수 있습니다.
