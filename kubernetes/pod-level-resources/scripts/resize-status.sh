#!/usr/bin/env bash
# resize 전후에 비교할 Pod 필드를 한 번에 출력한다.
# 사용법: scripts/resize-status.sh <pod 이름>
set -euo pipefail

POD="${1:?pod 이름을 넣으세요}"

# spec은 원하는 값, status는 kubelet이 cgroup에 적용한 값, allocated는 kubelet이 받아들인 request다.
kubectl get pod "$POD" -n "${NAMESPACE:-default}" -o jsonpath='spec      = {.spec.resources}{"\n"}status    = {.status.resources}{"\n"}allocated = {.status.allocatedResources}{"\n"}restarts  = {range .status.containerStatuses[*]}{.name}:{.restartCount} {end}{"\n"}container = {range .status.containerStatuses[*]}{.containerID}{" "}{end}{"\n"}{range .status.conditions[*]}{.type}|{.status}|{.reason}|{.message}{"\n"}{end}' \
  | grep -vE '^(PodReadyToStartContainers|Initialized|Ready|ContainersReady|PodScheduled)\|' \
  | sed -E 's#containerd://([0-9a-f]{12})[0-9a-f]*#\1#g'
