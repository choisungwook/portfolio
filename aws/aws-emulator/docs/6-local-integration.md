# 시나리오 6. DynamoDB와 Lambda의 로컬 통합 테스트

DynamoDB에 항목을 만들어 조회하고, 삭제 후에는 항목이 사라졌는지 조회합니다. 같은 키에 `NEW` 상태의 항목을 다시 넣고 Lambda를 호출한 뒤, DynamoDB를 직접 읽어 `PAID`로 바뀌었는지 확인합니다. Lambda 응답과 저장 상태를 둘 다 검사할 수 있습니다.

[Terraform 실습 환경](6-setup.md)을 준비한 뒤 `aws/aws-emulator`에서 진행합니다. AWS Emulator v1.0.823과 Terraform AWS provider 6.74.0에서 검증했습니다.

## 1. DynamoDB 항목 생성·조회·삭제

Terraform output에서 테이블과 함수 이름을 읽습니다. `order_id`는 콘솔에서 직접 실습할 때 쓰는 키입니다.

```bash
table_name=$(terraform -chdir=terraform/local output -raw table_name)
function_name=$(terraform -chdir=terraform/local output -raw function_name)
order_key='{"order_id":{"S":"manual-order"}}'
order_item='{"order_id":{"S":"manual-order"},"status":{"S":"NEW"}}'
```

`PutItem` 후 `GetItem`을 실행하면 `NEW`가 나옵니다. `DeleteItem` 후에는 같은 조회가 `null`을 돌려줍니다. 바로 앞 쓰기 결과를 확인하기 위해 `--consistent-read`를 지정합니다. [AWS CLI GetItem](https://docs.aws.amazon.com/cli/latest/reference/dynamodb/get-item.html)

```bash
aws dynamodb put-item --table-name "$table_name" --item "$order_item"
aws dynamodb get-item --table-name "$table_name" --key "$order_key" \
  --consistent-read --query 'Item.status.S' --output json
aws dynamodb delete-item --table-name "$table_name" --key "$order_key"
aws dynamodb get-item --table-name "$table_name" --key "$order_key" \
  --consistent-read --query Item --output json
```

공식 AWS Emulator에는 GUI가 없습니다. 여러 항목을 확인할 때는 실습 테이블을 `Scan`하고, CLI의 표 출력으로 키와 상태만 표시할 수 있습니다. [AWS Emulator 개요](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html)

```bash
aws dynamodb scan --table-name "$table_name" --consistent-read \
  --query 'Items[].{Order:order_id.S,Status:status.S}' --output table
```

## 2. Lambda로 DynamoDB 업데이트

`NEW` 상태의 항목을 다시 넣고 `Invoke`에 주문 키와 새 상태를 전달합니다. [핸들러](../terraform/modules/workload/lambda/handler.py)는 실행 역할의 권한으로 `UpdateItem`을 호출합니다. 키가 없는 경우에는 조건식이 업데이트를 거부합니다.

```bash
aws dynamodb put-item --table-name "$table_name" --item "$order_item"
result_file=$(mktemp)
aws lambda invoke --function-name "$function_name" \
  --cli-binary-format raw-in-base64-out \
  --payload '{"order_id":"manual-order","status":"PAID"}' "$result_file"
cat "$result_file"
aws dynamodb get-item --table-name "$table_name" --key "$order_key" \
  --consistent-read --query 'Item.status.S' --output json
aws dynamodb delete-item --table-name "$table_name" --key "$order_key"
rm "$result_file"
```

v1.0.823에서 Lambda 응답과 DynamoDB 조회 값이 모두 `PAID`였습니다. [검증 스크립트](../probes/dynamodb_lambda.sh)는 CI 작업에서도 같은 두 단계를 실행할 수 있습니다. 이 스크립트는 실행마다 새 키를 쓰고, 항목이 없거나 기대한 값과 다르면 실패합니다.

```bash
bash probes/dynamodb_lambda.sh
```

## 3. SNS 이벤트 전달 추가 실습

Lambda를 호출하는 주체를 CLI에서 SNS로 바꿔 볼 수 있습니다. [SNS 검증 스크립트](../probes/lambda_sns.sh)는 별도의 Lambda를 표준 토픽에 구독시키고, 발행한 고유 메시지가 핸들러의 CloudWatch Logs에 남았는지 확인합니다. 실행 시 `zip`과 `jq`가 필요합니다. [AWS SNS 트리거 문서](https://docs.aws.amazon.com/lambda/latest/dg/with-sns.html)

```bash
bash probes/lambda_sns.sh
```
