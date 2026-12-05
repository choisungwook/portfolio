# 시나리오 8. Lambda 코드 오류를 배포 전에 emulator에서 잡기

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Lambda 함수를 실제 AWS에 배포하기 전에, 배포된 상태와 같은 조건에서 호출해 코드 오류와 권한 오류를 찾아내는 기능 |
| 쓰는 도구 | AWS CLI, [lambda/src](../lambda/src/), [lambda/buggy](../lambda/buggy/), [probes/lambda_check.py](../probes/lambda_check.py) |
| 입력 | 주문 이벤트 `{"order_id": ..., "qty": 2, "price": "10.00"}` |
| 작업 | 1. 버그가 있는 함수 배포 2. 단위 테스트 통과 확인 3. 권한 오류 확인과 수정 4. 계산 오류 확인과 수정 5. 정리 |
| 달성할 것 | 단위 테스트가 통과한 함수도 실제 호출에서는 실패할 수 있다는 것을 재현하고, 호출 한 번으로 응답과 저장 상태를 함께 검사하는 방법을 안다 |

## emulator 이전의 Lambda 테스트는 "배포하고 invoke"였습니다

Lambda 코드를 확인하는 가장 확실한 방법은 지금도 실제 AWS에 배포한 뒤 `aws lambda invoke`로 호출하는 것입니다. 핸들러를 로컬 Python에서 직접 import해 부르는 단위 테스트는 빠르지만, 실행 역할(Execution Role)의 권한, 환경 변수, zip에 실제로 들어간 파일, JSON 이벤트의 타입처럼 **배포된 함수만 가진 조건**을 확인하지 못합니다. `sam local invoke`는 Docker로 Lambda 런타임을 띄워 주지만, 함수 안에서 부르는 DynamoDB는 여전히 실제 AWS를 가리키고 IAM 권한도 평가하지 않습니다.

AWS Emulator는 Lambda와 DynamoDB, IAM을 한 프로세스 안에서 같이 흉내 냅니다. 함수를 emulator에 배포하면 실행 역할로 서명한 요청이 emulator의 DynamoDB로 가고, 역할 정책이 없으면 실제 AWS와 같은 메시지로 거부됩니다. "배포하고 invoke"를 계정과 비용 없이 1초 안쪽으로 반복할 수 있게 되는 것이 이 시나리오에서 확인할 핵심입니다.

경계도 분명히 해 둡니다. emulator의 Lambda는 실제 Lambda 런타임 컨테이너가 아니라 emulator 바이너리 안에 내장된 CPython 3.12로 핸들러를 실행합니다. 순수 Python 코드와 의존성은 그대로 돌지만, C 확장 모듈이 들어간 패키지는 불러오지 못합니다([부록](#부록-실무에서-얻는-것)). 성능, 메모리, 동시성도 이 시나리오의 대상이 아닙니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| 실행 역할(Execution Role) | 함수가 AWS API를 부를 때 쓰는 IAM 역할. 함수 코드 안의 boto3가 이 역할로 서명합니다 | `cli-order-total` 역할 |
| `FunctionError` | 함수가 예외로 끝났을 때 `Invoke` 응답에 붙는 필드. HTTP 상태는 여전히 200입니다 | `Unhandled` |
| `LogType=Tail` | `Invoke` 응답에 실행 로그의 마지막 4KB를 base64로 실어 달라는 옵션 | `lambda_check.py`가 실패 시 출력하는 traceback |
| 단위 테스트 | 핸들러나 함수를 로컬 Python에서 직접 호출하는 테스트 | `order_total(2, 10) == "20"` |

## 이 기능이 필요한 이유

이 실습의 함수는 주문 수량과 단가를 곱해 DynamoDB에 저장합니다. 의도적으로 넣은 오류는 두 가지이고, 둘 다 단위 테스트로는 드러나지 않습니다.

| 오류 | 단위 테스트 | emulator 호출 | 실제 원인 |
|---|---|---|---|
| 실행 역할에 `dynamodb:PutItem`이 없음 | 로컬 자격 증명으로 실행되므로 모름 | `AccessDeniedException` | 배포 설정 |
| `qty * price`에서 `price`가 문자열 | 테스트 작성자가 `price=10`(숫자)을 넣어 통과 | 응답 200, 값 `10.0010.00` | 이벤트 JSON의 실제 타입 |

두 번째 오류가 특히 위험합니다. 함수는 예외 없이 200으로 끝나고 잘못된 값을 저장하므로, `FunctionError`만 보는 검사로는 놓칩니다. 그래서 [검사 스크립트](../probes/lambda_check.py)는 응답의 `total`과 DynamoDB에 실제로 저장된 `total`을 모두 기대값 `20.00`과 비교합니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| [lambda/src/app.py](../lambda/src/app.py) | 핸들러. 총액을 계산해 `TABLE_NAME` 테이블에 `PutItem`하고 같은 값을 반환합니다 |
| [lambda/src/pricing.py](../lambda/src/pricing.py) | 올바른 계산. `Decimal(price) * qty` |
| [lambda/buggy/pricing.py](../lambda/buggy/pricing.py) | 의도적 버그. `qty * price` |
| [probes/lambda_check.py](../probes/lambda_check.py) | 실제 JSON 이벤트로 한 번 호출하고 응답과 저장값을 검사. 실패하면 오류 유형과 로그 끝부분을 출력하고 종료 코드 1 |
| AWS Emulator | Lambda 실행, 실행 역할의 IAM 평가, DynamoDB 저장 |

## 흐름

검사 스크립트가 함수를 한 번 호출할 때 요청이 지나는 경로와 두 오류가 드러나는 지점입니다.

```mermaid
sequenceDiagram
  participant C as lambda_check.py
  participant L as Lambda (emulator)
  participant I as IAM 평가 (emulator)
  participant D as DynamoDB (emulator)
  C->>L: Invoke {"qty": 2, "price": "10.00"}
  L->>L: order_total(2, "10.00")
  Note over L: 버그 버전은 "10.0010.00"
  L->>I: PutItem (실행 역할로 서명)
  I-->>L: 정책 없으면 AccessDeniedException
  I->>D: 허용되면 저장
  L-->>C: 200 + total 또는 FunctionError
  C->>D: GetItem으로 저장값 재확인
```

## 실습

[Docker 실행](6-setup.md#docker-실행)을 마친 셸에서 `aws/aws-emulator` 디렉터리로 이동해 진행합니다. 도구 준비는 [Lambda 실습 도구](6-setup.md#lambda-실습-도구-시나리오-89)에 있습니다. AWS Emulator v1.0.1046(2026.12.04)에서 검증했습니다.

### 1. 테이블, 권한 없는 실행 역할, 버그 버전 함수 생성

먼저 테이블을 만들고 `ACTIVE`가 될 때까지 기다립니다. 기다리지 않고 바로 호출하면 권한 오류 대신 `ResourceNotFoundException`이 먼저 나옵니다([troubleshooting](troubleshooting.md#lambda가-권한-오류-대신-resourcenotfoundexception을-냄)).

```bash
cd aws/aws-emulator
aws dynamodb create-table --table-name cli-order-total --billing-mode PAY_PER_REQUEST \
  --attribute-definitions AttributeName=order_id,AttributeType=S \
  --key-schema AttributeName=order_id,KeyType=HASH --query TableDescription.TableStatus --output text
aws dynamodb wait table-exists --table-name cli-order-total
```

실행 역할은 신뢰 정책(Lambda가 이 역할을 맡을 수 있다는 선언)만 두고 권한 정책은 일부러 붙이지 않습니다.

```bash
role_arn=$(aws iam create-role --role-name cli-order-total --assume-role-policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  --query Role.Arn --output text)
```

zip에는 올바른 `app.py`와 버그가 있는 `pricing.py`를 함께 넣습니다. `--environment`로 넘긴 `TABLE_NAME`이 핸들러의 `os.environ["TABLE_NAME"]`이 됩니다.

```bash
work_dir=$(mktemp -d)
cp lambda/src/app.py lambda/buggy/pricing.py "$work_dir"
(cd "$work_dir" && zip -q function.zip app.py pricing.py)
aws lambda create-function --function-name cli-order-total --runtime python3.12 \
  --handler app.handler --role "$role_arn" --zip-file "fileb://$work_dir/function.zip" \
  --environment Variables={TABLE_NAME=cli-order-total} --query State --output text
aws lambda wait function-active-v2 --function-name cli-order-total
```

```text
CREATING
Pending
```

`create-function`은 `Pending`을 돌려주고, `wait function-active-v2`가 `Active`가 될 때까지 기다립니다. 실제 AWS와 같은 비동기 상태 전이입니다.

### 2. 버그 버전의 단위 테스트 통과 확인

테스트 작성자가 단가를 숫자로 넣었다고 가정하고 `order_total`을 직접 부릅니다.

```bash
(cd lambda/buggy && python3 -c 'from pricing import order_total; assert order_total(2, 10) == "20"; print(order_total(2, 10))')
```

```text
20
```

단위 테스트는 통과합니다. 이 테스트만 보고 배포하면 아래 두 오류를 실제 AWS에서 처음 만나게 됩니다.

### 3. 실행 역할 권한 오류 확인과 수정

검사 스크립트로 함수를 호출합니다. 스크립트는 `emulator.env`가 설정한 `AWS_ENDPOINT_URL`을 boto3가 그대로 읽으므로 endpoint 설정 코드가 없습니다.

```bash
uv run -q probes/lambda_check.py cli-order-total cli-order-total
```

```text
FAIL function error: ClientError: An error occurred (AccessDeniedException) when calling the PutItem operation: User: arn:aws:sts::000000000000:assumed-role/cli-order-total/cli-order-total is not authorized to perform: dynamodb:PutItem on resource: arn:aws:dynamodb:us-west-2:000000000000:table/cli-order-total because no identity-based policy allows the dynamodb:PutItem action
START RequestId: <실행마다 다름> Version: $LATEST
[ERROR] ClientError: An error occurred (AccessDeniedException) when calling the PutItem operation: ...
Traceback (most recent call last):
  File "/var/task/app.py", line 13, in handler
```

주체가 `assumed-role/cli-order-total/cli-order-total`, 즉 실행 역할을 맡은 함수 세션이라는 점을 봐야 합니다. emulator가 함수 코드의 boto3 호출을 실행 역할로 서명하고, 그 역할의 identity 정책을 평가해 거부한 것입니다. 로컬 단위 테스트는 개발자 자격 증명으로 실행되므로 이 오류를 재현할 방법이 없습니다.

역할에 이 테이블에 대한 `PutItem`만 허용하는 inline 정책을 붙입니다.

```bash
aws iam put-role-policy --role-name cli-order-total --policy-name put-order --policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"dynamodb:PutItem","Resource":"arn:aws:dynamodb:us-west-2:000000000000:table/cli-order-total"}]}'
```

### 4. 계산 오류 확인과 코드 수정

같은 검사를 다시 실행합니다.

```bash
uv run -q probes/lambda_check.py cli-order-total cli-order-total
```

```text
FAIL wrong total: returned='10.0010.00' stored='10.0010.00' expected='20.00'
```

이번에는 `FunctionError`가 없습니다. 함수는 200으로 끝났고 DynamoDB에도 값이 저장됐지만, 이벤트 JSON의 `"10.00"`이 문자열이라 Python의 `2 * "10.00"`이 문자열 반복이 됐습니다. 응답과 저장값을 기대값과 대조하지 않았다면 이 함수는 "정상 동작"으로 판정됐을 것입니다.

1단계의 임시 디렉터리에서 `pricing.py`를 올바른 파일로 덮어쓰고 zip을 다시 만들어 코드만 교체합니다.

```bash
cp lambda/src/pricing.py "$work_dir"
(cd "$work_dir" && zip -q function.zip app.py pricing.py)
aws lambda update-function-code --function-name cli-order-total \
  --zip-file "fileb://$work_dir/function.zip" --query LastUpdateStatus --output text
aws lambda wait function-updated-v2 --function-name cli-order-total
uv run -q probes/lambda_check.py cli-order-total cli-order-total
```

```text
InProgress
PASS cli-order-total: returned=20.00 stored=20.00
```

검사 한 번은 `uv` 시작 시간을 포함해 0.5초가 걸렸습니다. 테이블을 `Scan`하면 버그 버전이 남긴 항목과 수정 후 항목이 나란히 보입니다.

```bash
aws dynamodb scan --table-name cli-order-total --query 'Items[].{Order:order_id.S,Total:total.S}' --output table
```

```text
+-----------------+--------------+
|      Order      |    Total     |
+-----------------+--------------+
|  check-54abd3d3 |  10.0010.00  |
|  check-5889db01 |  20.00       |
+-----------------+--------------+
```

`order_id`는 검사마다 새로 만들어지므로 독자의 값은 다릅니다.

### 5. 리소스 정리

다음 시나리오는 SAM과 Terraform이 각자 리소스를 만들므로 CLI로 만든 것과 zip을 만든 임시 디렉터리를 지웁니다.

```bash
aws lambda delete-function --function-name cli-order-total >/dev/null
aws iam delete-role-policy --role-name cli-order-total --policy-name put-order
aws iam delete-role --role-name cli-order-total
aws dynamodb delete-table --table-name cli-order-total --query TableDescription.TableStatus --output text
rm -rf "$work_dir"
```

같은 검사를 SAM과 Terraform 배포 직후에 실행하는 방법은 [시나리오 9](9-lambda-deploy-sam-terraform.md)에서 이어집니다.

## 부록. 실무에서 얻는 것

**검사는 "예외가 없는가"가 아니라 "값이 맞는가"를 봐야 합니다.** 계산 오류는 `StatusCode 200`이었고 `FunctionError`도 없었습니다. 배포 후 smoke test가 `FunctionError`만 확인한다면 같은 오류를 그대로 통과시킵니다. 저장 상태까지 다시 읽는 검사가 필요합니다.

**emulator는 실행 역할 권한을 평가합니다.** v1.0.1046에서 정책 없는 역할의 `PutItem`과 `ListTables`가 모두 `AccessDeniedException`으로 거부됐습니다. 다만 [시나리오 4](4-limits.md)에서 본 것처럼 확인한 범위는 "허용 정책이 없으면 거부"라는 암묵적 Deny입니다. 조건(Condition)이나 리소스 범위를 세밀하게 좁힌 정책은 실제 AWS에서 한 번 더 확인합니다.

**C 확장 모듈은 emulator에서만 실패합니다.** 런타임 정보를 반환하는 함수로 확인하면 `sys.executable`이 `/usr/bin/aws-emulator`이고, Python은 `CPython 3.12.0 with rustc`로 빌드된 내장 인터프리터였습니다. 같은 zip에 순수 Python 패키지 `requests`를 넣으면 import되지만, Rust로 컴파일된 `orjson`은 `x86_64`와 `arm64` wheel 모두 `No module named 'orjson.orjson'`으로 실패했습니다. 실제 Lambda에서는 아키텍처에 맞는 manylinux wheel이 로드되므로, 이 실패는 emulator 쪽의 한계입니다. `numpy`, `pydantic`처럼 C·Rust 확장에 의존하는 함수는 emulator 검사 대상에서 빼거나 실제 AWS에서 검사합니다.

**함수 안의 boto3도 emulator가 제공합니다.** 내장 런타임의 `boto3.__version__`은 `1.0.0`이었고 `/var/runtime/botocore`에서 로드됐습니다. 함수 코드가 최신 boto3에만 있는 API를 쓴다면 zip에 boto3를 함께 넣거나 실제 AWS에서 확인합니다.

## 참고 문서

1. [Lambda execution role](https://docs.aws.amazon.com/lambda/latest/dg/lambda-intro-execution-role.html)
2. [Invoke API](https://docs.aws.amazon.com/lambda/latest/api/API_Invoke.html)
3. [What is AWS Emulator?](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html)
