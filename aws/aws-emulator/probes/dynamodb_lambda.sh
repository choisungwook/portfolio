#!/usr/bin/env bash
set -euo pipefail

: "${AWS_ENDPOINT_URL:?Source emulator.env first}"
[[ "$AWS_ENDPOINT_URL" =~ ^https://127\.0\.0\.1:[0-9]+$ ]]

aws_local() {
  aws --endpoint-url "$AWS_ENDPOINT_URL" "$@"
}

test "$(aws_local sts get-caller-identity --query Account --output text)" = 000000000000

table_name=$(terraform -chdir=terraform/local output -raw table_name)
function_name=$(terraform -chdir=terraform/local output -raw function_name)
work_dir=$(mktemp -d)
order_id="test-$(basename "$work_dir")"
key=$(jq -nc --arg id "$order_id" '{order_id:{S:$id}}')
item=$(jq -c '. + {status:{S:"NEW"}}' <<< "$key")

cleanup() {
  delete_order >/dev/null
  rm -rf "$work_dir"
}

put_order() {
  aws_local dynamodb put-item --table-name "$table_name" --item "$item"
}

get_status() {
  aws_local dynamodb get-item --table-name "$table_name" --key "$key" \
    --consistent-read --query 'Item.status.S' --output json
}

delete_order() {
  aws_local dynamodb delete-item --table-name "$table_name" --key "$key"
}

trap cleanup EXIT

put_order
get_status | jq -e '. == "NEW"' >/dev/null
delete_order
aws_local dynamodb get-item --table-name "$table_name" --key "$key" \
  --consistent-read --query Item --output json | jq -e '. == null' >/dev/null
echo 'DynamoDB PutItem → GetItem → DeleteItem: passed'

put_order
payload=$(jq -nc --arg id "$order_id" '{order_id:$id,status:"PAID"}')
aws_local lambda invoke --function-name "$function_name" --cli-binary-format raw-in-base64-out \
  --payload "$payload" "$work_dir/result.json" \
  | jq -e '.StatusCode == 200 and (has("FunctionError") | not)' >/dev/null \
  || { cat "$work_dir/result.json" >&2; exit 1; }
jq -e '.status == "PAID"' "$work_dir/result.json" >/dev/null
get_status | jq -e '. == "PAID"' >/dev/null
echo 'Lambda Invoke → DynamoDB UpdateItem → GetItem: NEW → PAID'
