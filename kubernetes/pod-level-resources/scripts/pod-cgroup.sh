#!/usr/bin/env bash
# Pod와 container의 cgroup에 실제로 걸린 CPU·메모리 값을 출력한다.
# 사용법: scripts/pod-cgroup.sh <pod 이름> [측정 초]
#   측정 초를 주면 그 시간 동안 쓴 CPU(core)와 throttling 횟수도 함께 출력한다.
# cgroup v1과 v2의 파일 이름 차이는 node 안에서 흡수한다.
set -euo pipefail

POD="${1:?pod 이름을 넣으세요}"
WINDOW="${2:-0}"
NAMESPACE="${NAMESPACE:-default}"
NODE="${NODE:-plr-control-plane}"

POD_UID="$(kubectl get pod "$POD" -n "$NAMESPACE" -o jsonpath='{.metadata.uid}')"
# "<container 이름>=<container ID>" 목록. ID 앞의 containerd:// 는 node 안에서 뗀다.
CONTAINERS="$(kubectl get pod "$POD" -n "$NAMESPACE" \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}={.containerID}{" "}{end}')"

docker exec -i -e POD_UID="$POD_UID" -e CONTAINERS="$CONTAINERS" -e WINDOW="$WINDOW" "$NODE" sh -s <<'NODE_SCRIPT'
set -eu
root=/sys/fs/cgroup
if [ -f "$root/cgroup.controllers" ]; then version=2; else version=1; fi

# systemd cgroup driver는 UID의 '-'를 '_'로 바꾼 디렉터리 이름을 쓴다.
uid_underscore="$(echo "$POD_UID" | tr '-' '_')"
find_dir() { # $1=controller(v1에서만 의미), $2=이름 조각
  if [ "$version" = 2 ]; then base="$root"; else base="$root/$1"; fi
  find "$base" -type d \( -name "*$2*" \) 2>/dev/null | head -1
}
pod_dir() { d="$(find_dir "$1" "pod$uid_underscore")"; [ -n "$d" ] || d="$(find_dir "$1" "pod$POD_UID")"; echo "$d"; }

cpu_limit() { # $1=cpu controller의 cgroup 디렉터리
  if [ "$version" = 2 ]; then
    set -- $(cat "$1/cpu.max"); quota="$1"; period="$2"
  else
    quota="$(cat "$1/cpu.cfs_quota_us")"; period="$(cat "$1/cpu.cfs_period_us")"
  fi
  if [ "$quota" = max ] || [ "$quota" = -1 ]; then echo "unlimited"; else awk "BEGIN{printf \"%.2f core\", $quota/$period}"; fi
}
cpu_weight() {
  if [ "$version" = 2 ]; then echo "weight=$(cat "$1/cpu.weight")"; else echo "shares=$(cat "$1/cpu.shares")"; fi
}
mem_limit() { # $1=memory controller의 cgroup 디렉터리
  if [ "$version" = 2 ]; then v="$(cat "$1/memory.max")"; else v="$(cat "$1/memory.limit_in_bytes")"; fi
  # v1은 제한이 없을 때 매우 큰 수(약 8EiB)를 돌려준다.
  if [ "$v" = max ] || [ "${#v}" -ge 16 ]; then echo "unlimited"; else awk "BEGIN{printf \"%dMi\", $v/1048576}"; fi
}
cpu_usage_ns() { # 누적 CPU 사용 시간(ns)
  if [ "$version" = 2 ]; then awk '/^usage_usec/{printf "%d", $2*1000}' "$1/cpu.stat"; else cat "$1/cpuacct.usage"; fi
}
throttled() { awk '/^nr_throttled/{print $2}' "$1/cpu.stat"; }

cpu_dir="$(pod_dir cpu)"; mem_dir="$(pod_dir memory)"; acct_dir="$(pod_dir cpuacct)"
[ -n "$cpu_dir" ] || { echo "pod cgroup을 찾지 못했습니다: $POD_UID" >&2; exit 1; }

names="pod"; cpu_dirs="$cpu_dir"; mem_dirs="$mem_dir"; acct_dirs="$acct_dir"
for entry in $CONTAINERS; do
  name="${entry%%=*}"; id="${entry##*//}"
  names="$names $name"
  cpu_dirs="$cpu_dirs $(find_dir cpu "$id")"
  mem_dirs="$mem_dirs $(find_dir memory "$id")"
  acct_dirs="$acct_dirs $(find_dir cpuacct "$id")"
done

if [ "$WINDOW" -gt 0 ]; then
  before=""; tbefore=""
  for d in $acct_dirs; do before="$before $(cpu_usage_ns "$d")"; done
  for d in $cpu_dirs; do tbefore="$tbefore $(throttled "$d")"; done
  sleep "$WINDOW"
fi

echo "cgroup v$version"
if [ "$WINDOW" -gt 0 ]; then
  printf '%-9s %-10s %-10s %-13s %-10s %s\n' SCOPE CPU_LIMIT MEM_LIMIT CPU_WEIGHT CPU_USED THROTTLED
else
  printf '%-9s %-10s %-10s %s\n' SCOPE CPU_LIMIT MEM_LIMIT CPU_WEIGHT
fi
i=1
for name in $names; do
  c="$(echo $cpu_dirs | cut -d' ' -f$i)"; m="$(echo $mem_dirs | cut -d' ' -f$i)"; a="$(echo $acct_dirs | cut -d' ' -f$i)"
  if [ "$WINDOW" -gt 0 ]; then
    b="$(echo $before | cut -d' ' -f$i)"; tb="$(echo $tbefore | cut -d' ' -f$i)"
    used="$(awk "BEGIN{printf \"%.2f core\", ($(cpu_usage_ns "$a")-$b)/1e9/$WINDOW}")"
    printf '%-9s %-10s %-10s %-13s %-10s %s\n' "$name" "$(cpu_limit "$c")" "$(mem_limit "$m")" "$(cpu_weight "$c")" "$used" "+$(( $(throttled "$c") - tb ))"
  else
    printf '%-9s %-10s %-10s %s\n' "$name" "$(cpu_limit "$c")" "$(mem_limit "$m")" "$(cpu_weight "$c")"
  fi
  i=$((i+1))
done
NODE_SCRIPT
