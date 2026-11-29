#!/usr/bin/env bash
set -euo pipefail

: "${AWS_ENDPOINT_URL:?Source emulator.env first}"
[[ "$AWS_ENDPOINT_URL" =~ ^https://127\.0\.0\.1:[0-9]+$ ]]
aws_local() {
  aws --endpoint-url "$AWS_ENDPOINT_URL" "$@"
}

if [[ $(aws_local sts get-caller-identity --query Account --output text) != 000000000000 ]]; then
  echo "Expected AWS Emulator account 000000000000" >&2
  exit 1
fi

work_dir=$(mktemp -d)
name="emulator-sns-$(basename "$work_dir" | tr '[:upper:]' '[:lower:]' | tr -cd '[:alnum:]' | tail -c 16)"
log_group="/aws/lambda/$name"
role_arn=
topic_arn=
subscription_arn=

cleanup() {
  if [[ -n "$subscription_arn" ]]; then
    aws_local sns unsubscribe --subscription-arn "$subscription_arn" || true
  fi
  if [[ -n "$topic_arn" ]]; then
    aws_local sns delete-topic --topic-arn "$topic_arn" || true
  fi
  aws_local lambda delete-function --function-name "$name" >/dev/null 2>&1 || true
  aws_local logs delete-log-group --log-group-name "$log_group" 2>/dev/null || true
  if [[ -n "$role_arn" ]]; then
    aws_local iam delete-role-policy --role-name "$name" --policy-name write-logs 2>/dev/null || true
    aws_local iam delete-role --role-name "$name" || true
  fi
  rm -rf "$work_dir"
}
trap cleanup EXIT

cat > "$work_dir/handler.py" <<'PY'
def handler(event, context):
    if "Records" in event:
        message = event["Records"][0]["Sns"]["Message"]
        print("sns-delivered:" + message)
        return {"message": message}
    return {"message": event["message"]}
PY
(cd "$work_dir" && zip -q handler.zip handler.py)

role_arn=$(aws_local iam create-role --role-name "$name" --assume-role-policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' \
  --query Role.Arn --output text)
aws_local logs create-log-group --log-group-name "$log_group"
aws_local iam put-role-policy --role-name "$name" --policy-name write-logs --policy-document "$(
  jq -nc --arg resource "arn:aws:logs:${AWS_REGION}:000000000000:log-group:$log_group:*" '{
    Version:"2012-10-17",Statement:[{Effect:"Allow",Action:["logs:CreateLogStream","logs:PutLogEvents"],Resource:$resource}]
  }'
)"
function_arn=$(aws_local lambda create-function --function-name "$name" --runtime python3.12 \
  --handler handler.handler --role "$role_arn" --zip-file "fileb://$work_dir/handler.zip" \
  --query FunctionArn --output text)
aws_local lambda wait function-active-v2 --function-name "$name"

aws_local lambda invoke --function-name "$name" --cli-binary-format raw-in-base64-out \
  --payload '{"message":"direct-invoke"}' "$work_dir/result.json" \
  | jq -e '.StatusCode == 200 and (has("FunctionError") | not)' >/dev/null
jq -e '.message == "direct-invoke"' "$work_dir/result.json" >/dev/null
echo "Lambda Invoke: direct-invoke"

topic_arn=$(aws_local sns create-topic --name "$name" --query TopicArn --output text)
aws_local lambda add-permission --function-name "$name" --statement-id sns-test \
  --action lambda:InvokeFunction --principal sns.amazonaws.com --source-arn "$topic_arn" >/dev/null
subscription_arn=$(aws_local sns subscribe --topic-arn "$topic_arn" --protocol lambda \
  --notification-endpoint "$function_arn" --query SubscriptionArn --output text)
aws_local sns publish --topic-arn "$topic_arn" --message "$name" >/dev/null

for attempt in {1..15}; do
  if aws_local logs filter-log-events --log-group-name "$log_group" --output json 2>/dev/null \
    | jq -e --arg marker "sns-delivered:$name" 'any(.events[]; .message | contains($marker))' >/dev/null; then
    echo "SNS → Lambda: sns-delivered:$name"
    exit 0
  fi
  sleep 1
done
echo "SNS delivery was not observed in $log_group" >&2
exit 1
