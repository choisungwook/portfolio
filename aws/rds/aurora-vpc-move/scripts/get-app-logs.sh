#!/usr/bin/env bash
set -euo pipefail

config_file="${1:?Pass the path to the Terraform lab output JSON}"
command_id="${2:?Pass the AWS Systems Manager command ID}"
region=$(jq -er '.region' "$config_file")
group=$(jq -er '.app_log_group' "$config_file")

aws logs filter-log-events --region "$region" --log-group-name "$group" \
  --log-stream-name-prefix "$command_id/" --output json \
  | jq -r '.events[] | select(.logStreamName | endswith("/stdout")) | .message | split("\n")[] | select(length>0)'
