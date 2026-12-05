# 시나리오 9. SAM과 Terraform 배포를 emulator에서 검증하기

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | IaC 도구의 빌드·배포 결과물이 실제로 호출 가능한 함수인지, 실제 AWS에 올리기 전에 emulator에서 확인하는 기능 |
| 쓰는 도구 | AWS SAM CLI, Terraform, [probes/lambda_check.py](../probes/lambda_check.py) |
| 입력 | [lambda/src](../lambda/src/)의 같은 코드, [lambda/sam/template.yaml](../lambda/sam/template.yaml), [terraform/local/order-total](../terraform/local/order-total/) |
| 작업 | SAM 1. 빌드와 배포 2. handler 실수 재현과 복구 3. 정리 / Terraform 1. 배포 2. 패키징 실수 재현과 복구 3. 정리 |
| 달성할 것 | 배포 명령이 성공해도 함수가 깨져 있을 수 있음을 재현하고, 배포 직후 검사 한 번으로 잡는 파이프라인 구조를 안다 |

독자가 SAM 템플릿과 Terraform의 `aws_lambda_function`을 이미 써 봤다고 가정합니다. 도구마다 5분 안쪽으로 끝나는 분량입니다.

## 배포 성공과 함수 정상은 다른 이야기입니다

`sam deploy`가 `Successfully created/updated stack`을 출력하고 `terraform apply`가 `Apply complete!`를 출력했다는 것은 Lambda API가 함수 리소스를 받아들였다는 뜻입니다. zip 안에 필요한 모듈이 다 들어갔는지, `Handler` 문자열이 실제 함수 이름과 맞는지는 Lambda가 함수를 처음 **실행**할 때 확인합니다. 그래서 이런 실수는 배포 단계가 아니라 첫 호출에서 `Runtime.HandlerNotFound`나 `Runtime.ImportModuleError`로 드러납니다.

emulator 이전에는 이 확인을 하려면 개발 계정에 실제로 배포해야 했습니다. SAM은 CloudFormation 스택과 S3 버킷까지 만들고, 실패하면 롤백을 기다려야 합니다. emulator는 CloudFormation, S3, IAM, Lambda, DynamoDB를 모두 흉내 내므로 **같은 배포 명령을 endpoint만 바꿔** 로컬에서 돌리고, 바로 이어서 [시나리오 8](8-lambda-code-errors.md)의 검사를 실행할 수 있습니다.

### 두 도구에서 같은 이름, 다른 뜻

| 용어 | SAM | Terraform |
|---|---|---|
| 빌드 | `sam build`가 `CodeUri`를 복사하고 `requirements.txt`의 의존성을 설치해 `.aws-sam/build`에 둡니다 | 빌드 단계가 없습니다. `archive_file`이 지정한 파일이나 디렉터리를 그대로 zip으로 묶습니다 |
| 배포 | `sam deploy`가 zip을 S3에 올리고 CloudFormation 스택을 만들거나 바꿉니다 | `terraform apply`가 Lambda API를 직접 호출합니다. S3와 CloudFormation을 쓰지 않습니다 |
| 실행 역할 | `Policies`의 정책 템플릿(`DynamoDBWritePolicy`)으로 SAM이 역할을 생성합니다 | `aws_iam_role`과 `aws_iam_role_policy`를 직접 선언합니다 |
| emulator가 받아야 하는 서비스 | CloudFormation, S3, IAM, Lambda, DynamoDB, STS | IAM, Lambda, DynamoDB, STS |

### 의도적으로 넣는 실수

| 도구 | 실수 | 재현 방법 | 배포 결과 | 첫 호출 결과 |
|---|---|---|---|---|
| SAM | `Handler`가 `app.handle`(실제 함수는 `handler`) | `--parameter-overrides HandlerName=app.handle` | 성공 | `Runtime.HandlerNotFound` |
| Terraform | zip에 `app.py`만 넣고 `pricing.py`를 빠뜨림 | `-var package_only_app_py=true` | 성공 | `Runtime.ImportModuleError` |

실수를 파일 수정 대신 파라미터와 변수로 켜는 이유는, 같은 템플릿으로 고장과 복구를 오가며 결과만 비교하기 위해서입니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| [lambda/sam/template.yaml](../lambda/sam/template.yaml) | `sam-order-total` 테이블, 함수, 정책 템플릿. `HandlerName` 파라미터가 실수 재현 스위치 |
| [terraform/local/order-total/main.tf](../terraform/local/order-total/main.tf) | `tf-order-total` 테이블, 역할, 함수. `package_only_app_py` 변수가 실수 재현 스위치 |
| [terraform/local/order-total/providers.tf](../terraform/local/order-total/providers.tf) | IAM, Lambda, DynamoDB, STS endpoint를 emulator로 보내고 계정 `000000000000`만 허용 |
| [probes/lambda_check.py](../probes/lambda_check.py) | 배포 직후 한 번 호출해 응답과 저장값을 검사 |

## 흐름

두 도구가 같은 코드를 서로 다른 경로로 emulator에 배포하고, 마지막 검사는 같은 스크립트로 하는 구조입니다.

```mermaid
flowchart LR
  SRC["lambda/src<br/>app.py, pricing.py"]
  subgraph SAM["SAM"]
    B["sam build<br/>.aws-sam/build"] --> D["sam deploy"]
  end
  subgraph TF["Terraform"]
    A["archive_file<br/>function.zip"] --> P["terraform apply"]
  end
  SRC --> B
  SRC --> A
  D -->|"S3 업로드, CloudFormation 스택"| EMU["AWS Emulator<br/>Lambda, DynamoDB, IAM"]
  P -->|"Lambda API 직접 호출"| EMU
  EMU --> CHK["lambda_check.py<br/>Invoke 후 값 대조"]
```

## SAM 예제

[Docker 실행](6-setup.md#docker-실행)을 마친 셸에서 `aws/aws-emulator/lambda/sam`으로 이동합니다. SAM CLI는 설치하지 않고 `uvx`로 실행합니다([Lambda 실습 도구](6-setup.md#lambda-실습-도구-시나리오-89)). SAM CLI 1.174.1, AWS Emulator v1.0.1046에서 검증했습니다.

### 1. 빌드, emulator 배포, 검사

`sam build`는 `CodeUri: ../src/`를 `.aws-sam/build`로 복사합니다. 이 단계는 로컬 작업이라 emulator와 관계없습니다.

```bash
cd aws/aws-emulator/lambda/sam
uvx --from aws-sam-cli sam build
```

```text
Build Succeeded
```

`sam deploy`는 셸의 `AWS_ENDPOINT_URL`을 따르므로 템플릿과 명령에 emulator 주소가 없습니다. `--resolve-s3`는 패키지를 올릴 S3 버킷을 `aws-sam-cli-managed-default` 스택으로 자동 생성하는 옵션이고, `--capabilities CAPABILITY_IAM`은 템플릿이 IAM 역할을 만든다는 것을 승인합니다.

```bash
uvx --from aws-sam-cli sam deploy --stack-name sam-order-total --resolve-s3 \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-progressbar
```

```text
CREATE_COMPLETE          AWS::DynamoDB::Table     OrdersTable              -
CREATE_COMPLETE          AWS::IAM::Role           OrderTotalFunctionRole   -
CREATE_COMPLETE          AWS::Lambda::Function    OrderTotalFunction       -
CREATE_COMPLETE          AWS::CloudFormation::S   sam-order-total          -
Successfully created/updated stack - sam-order-total in us-west-2
```

첫 배포는 45.9초가 걸렸습니다. 리소스 생성 자체는 빠르지만 SAM CLI가 CloudFormation 이벤트를 5초 간격으로 조회하기 때문입니다. `Transform: AWS::Serverless-2016-10-31`도 emulator의 CloudFormation이 그대로 처리했습니다. 이어서 배포된 함수를 검사합니다.

```bash
cd ../..
uv run -q probes/lambda_check.py sam-order-total sam-order-total
```

```text
PASS sam-order-total: returned=20.00 stored=20.00
```

`DynamoDBWritePolicy` 정책 템플릿이 만든 역할로 `PutItem`이 허용됐다는 것까지 이 한 줄이 보여 줍니다.

### 2. handler 실수 재현과 복구

`HandlerName`을 `app.handle`로 바꿔 다시 배포합니다. `sam validate --lint`도 이 실수는 잡지 못합니다. 템플릿 입장에서는 올바른 문자열이기 때문입니다.

```bash
cd lambda/sam
uvx --from aws-sam-cli sam deploy --stack-name sam-order-total --resolve-s3 \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-progressbar \
  --parameter-overrides HandlerName=app.handle
cd ../..
uv run -q probes/lambda_check.py sam-order-total sam-order-total
```

```text
UPDATE_COMPLETE          AWS::Lambda::Function    OrderTotalFunction       -
UPDATE_COMPLETE          AWS::CloudFormation::S   sam-order-total          -
Successfully created/updated stack - sam-order-total in us-west-2
FAIL function error: Runtime.HandlerNotFound: Handler 'handle' missing on module 'app'
```

스택 갱신은 18.4초 만에 `UPDATE_COMPLETE`로 끝났지만 함수는 호출되지 않습니다. 배포 파이프라인이 `sam deploy`의 종료 코드만 본다면 이 상태로 다음 단계로 넘어갑니다. 파라미터를 되돌려 복구합니다.

```bash
cd lambda/sam
uvx --from aws-sam-cli sam deploy --stack-name sam-order-total --resolve-s3 \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-progressbar \
  --parameter-overrides HandlerName=app.handler
cd ../..
uv run -q probes/lambda_check.py sam-order-total sam-order-total
```

```text
Successfully created/updated stack - sam-order-total in us-west-2
PASS sam-order-total: returned=20.00 stored=20.00
```

### 3. 스택 삭제

`sam delete`는 스택과 S3에 올린 패키지를 지웁니다. `aws-sam-cli-managed-default` 스택은 남지만 emulator를 내리면 함께 사라집니다.

```bash
(cd lambda/sam && uvx --from aws-sam-cli sam delete --stack-name sam-order-total --no-prompts)
```

```text
Deleted successfully
```

## Terraform 예제

같은 셸의 `aws/aws-emulator`에서 진행합니다. 로컬 provider 설정은 [시나리오 6](6-setup.md#terraform-실행-디렉터리)과 같고, 이 디렉터리는 별도 state를 씁니다. Terraform 1.13.3, AWS provider 6.75.0, archive provider 2.8.1에서 검증했습니다.

### 1. 배포와 검사

`TF_VAR_emulator_endpoint`는 [Docker 실행](6-setup.md#docker-실행)에서 이미 export했습니다.

```bash
terraform -chdir=terraform/local/order-total init
terraform -chdir=terraform/local/order-total apply -auto-approve
uv run -q probes/lambda_check.py tf-order-total tf-order-total
```

```text
Apply complete! Resources: 4 added, 0 changed, 0 destroyed.
PASS tf-order-total: returned=20.00 stored=20.00
```

`apply`는 15.3초가 걸렸습니다. CloudFormation과 S3를 거치지 않고 Lambda API를 직접 부르므로 SAM보다 짧습니다.

### 2. 패키징 실수 재현과 복구

`package_only_app_py=true`는 `archive_file`이 `source_dir` 대신 `source_file = app.py`를 쓰게 합니다. 모듈을 하나에서 둘로 나눈 뒤 `archive_file`을 고치지 않은 상황입니다. zip 내용이 바뀌어 `source_code_hash`가 달라지므로 Terraform은 함수 코드만 교체합니다.

```bash
terraform -chdir=terraform/local/order-total apply -auto-approve -var package_only_app_py=true
uv run -q probes/lambda_check.py tf-order-total tf-order-total
```

```text
Apply complete! Resources: 0 added, 1 changed, 0 destroyed.
FAIL function error: Runtime.ImportModuleError: Unable to import module 'app': No module named 'pricing'
```

`terraform validate`와 `plan`은 zip 안의 파일 구성을 보지 않으므로 이 실수는 호출 전까지 드러나지 않습니다. 변수를 빼고 다시 적용하면 복구됩니다.

```bash
terraform -chdir=terraform/local/order-total apply -auto-approve
uv run -q probes/lambda_check.py tf-order-total tf-order-total
```

```text
Apply complete! Resources: 0 added, 1 changed, 0 destroyed.
PASS tf-order-total: returned=20.00 stored=20.00
```

### 3. 리소스 삭제

테이블, 역할, 정책, 함수 4개를 지웁니다. Terraform은 S3에 패키지를 올리지 않았으므로 따로 지울 것이 없습니다.

```bash
terraform -chdir=terraform/local/order-total destroy -auto-approve
```

```text
Destroy complete! Resources: 4 destroyed.
```

## 언제 어느 도구로 검증하는가

두 도구 모두 emulator에서 배포와 호출 검사가 됐으므로 선택 기준은 emulator가 아니라 팀이 이미 쓰는 배포 경로입니다. SAM을 쓰는 팀이라면 `sam build`가 의존성을 설치하는 단계까지 검증 대상에 들어가고, CloudFormation 스택 갱신과 롤백 동작도 emulator에서 함께 볼 수 있습니다. Terraform을 쓰는 팀이라면 빌드 단계가 없으므로 zip 구성 실수가 더 자주 생기고, 그만큼 `apply` 직후 호출 검사의 가치가 큽니다. 어느 쪽이든 파이프라인은 "배포 명령 → `lambda_check.py`" 두 줄이고, 두 번째 줄이 실패하면 실제 AWS 배포로 넘어가지 않게 합니다.

## 부록. 실무에서 얻는 것

**배포 단계의 성공 판정에 호출 검사를 붙입니다.** handler 실수와 패키징 실수 모두 배포 명령은 성공했고, `sam validate --lint`나 `terraform validate`도 통과했습니다. 두 실수를 잡은 것은 배포 후의 첫 호출뿐이었습니다.

**SAM 배포 시간은 대부분 대기입니다.** emulator에서 SAM 첫 배포는 45.9초, 갱신은 18.4초였고 Terraform은 생성 15.3초, 갱신 9.5초였습니다. SAM CLI의 이벤트 조회 간격 때문에 생긴 차이라서, 반복 실험이 많다면 Terraform 쪽 주기가 더 짧습니다.

**C 확장 의존성은 emulator 검사 대상에서 뺍니다.** [시나리오 8 부록](8-lambda-code-errors.md#부록-실무에서-얻는-것)에서 본 것처럼 `sam build`가 manylinux wheel을 정확히 설치해도 emulator의 내장 런타임은 C·Rust 확장을 불러오지 못합니다. 이런 함수는 emulator에서 `ImportModuleError`가 나와도 실제 Lambda에서는 정상일 수 있습니다.

## 참고 문서

1. [AWS SAM CLI command reference](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-sam-cli-command-reference.html)
2. [AWS SAM policy templates](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-policy-templates.html)
3. [Terraform aws_lambda_function](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/lambda_function)
4. [Terraform archive_file](https://registry.terraform.io/providers/hashicorp/archive/latest/docs/data-sources/file)
5. [Lambda handler in Python](https://docs.aws.amazon.com/lambda/latest/dg/python-handler.html)
