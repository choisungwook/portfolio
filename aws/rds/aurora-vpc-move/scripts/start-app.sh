#!/usr/bin/env bash
set -euo pipefail

config_file="${1:?Pass the path to the Terraform lab output JSON}"
duration="${2:-900}"
if [[ ! "$duration" =~ ^[1-9][0-9]{1,3}$ ]] || (( duration < 30 || duration > 1800 )); then
  printf 'Duration must be an integer from 30 to 1800 seconds.\n' >&2
  exit 2
fi

lab_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
region=$(jq -er '.region' "$config_file")
instance=$(jq -er '.instance' "$config_file")
group=$(jq -er '.app_log_group' "$config_file")
probe=$(base64 < "$lab_root/app/probe.py" | tr -d '\n')
config=$(jq -c '{region,endpoint,secret_arn,database,source_cidr,target_cidr}' "$config_file" | base64 | tr -d '\n')
parameters=$(jq -cn --arg probe "$probe" --arg config "$config" --arg duration "$duration" --arg timeout "$((duration+180))" '{
  executionTimeout: [$timeout],
  commands: [
    "set -eu",
    "app_dir=/opt/aurora-vpc-lab",
    "for attempt in $(seq 1 60); do test -f \"$app_dir/ready\" && break; sleep 2; done",
    "test -f \"$app_dir/ready\"",
    "rm -f \"$app_dir/stop\"",
    "printf %s " + ($probe|@sh) + " | base64 -d > \"$app_dir/probe.py\"",
    "printf %s " + ($config|@sh) + " | base64 -d > \"$app_dir/config.json\"",
    "exec \"$app_dir/venv/bin/python\" -u \"$app_dir/probe.py\" \"$app_dir/config.json\" " + ($duration|@sh)
  ]
}')
aws ssm send-command --region "$region" --instance-ids "$instance" --document-name AWS-RunShellScript \
  --comment "Aurora VPC move probe" --parameters "$parameters" \
  --cloud-watch-output-config "CloudWatchLogGroupName=$group,CloudWatchOutputEnabled=true" \
  --query 'Command.CommandId' --output text
