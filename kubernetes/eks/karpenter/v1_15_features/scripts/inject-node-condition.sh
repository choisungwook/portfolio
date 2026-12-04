#!/usr/bin/env bash
# KWOK 노드에 EKS Node Monitoring Agent가 붙이는 것과 같은 형태의 node condition을 주입한다.
# 사용: ./scripts/inject-node-condition.sh <node 이름> <KWOKUnhealthy|KWOKRebootRequired> [reason]
set -euo pipefail

node="$1"
condition_type="$2"
reason="${3:-SimulatedFault}"
now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

kubectl patch node "${node}" --subresource=status --type=json -p "[
  {\"op\": \"add\", \"path\": \"/status/conditions/-\", \"value\": {
    \"type\": \"${condition_type}\",
    \"status\": \"True\",
    \"reason\": \"${reason}\",
    \"message\": \"injected by handson\",
    \"lastHeartbeatTime\": \"${now}\",
    \"lastTransitionTime\": \"${now}\"
  }}
]"
