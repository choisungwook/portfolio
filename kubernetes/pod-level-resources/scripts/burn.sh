#!/usr/bin/env bash
# container 안에서 busy loop 2개를 정해진 시간 동안 돌려 CPU 2 core 분량의 부하를 만든다.
# 사용법: scripts/burn.sh <pod 이름> <container 이름> [초, 기본 30]
set -euo pipefail

POD="${1:?pod 이름을 넣으세요}"
CONTAINER="${2:?container 이름을 넣으세요}"
SECONDS_TO_BURN="${3:-30}"

# exec 세션이 끝나도 loop가 남도록 nohup과 출력 redirect로 터미널에서 떼어 낸다.
kubectl exec "$POD" -n "${NAMESPACE:-default}" -c "$CONTAINER" -- sh -c "
  for i in 1 2; do
    nohup timeout $SECONDS_TO_BURN sh -c 'while :; do :; done' >/dev/null 2>&1 &
  done"
