#!/usr/bin/env bash
# 시나리오 5개를 pool 크기 3가지와 block size 2가지로 돌려 실제 vLLM과 대조한다.
# 사용: bash verify/run.sh   (workspace 루트에서 실행, docs/setup.md의 .venv 필요)
set -euo pipefail

out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

for scenario in shared-system multi-turn dynamic-head many-tenants cache-salt; do
  for blocks in 64 96 192; do
    node verify/export_trace.js "$scenario" "$blocks" 400 7 16 >"$out/$scenario-$blocks-16.json"
  done
  node verify/export_trace.js "$scenario" 48 400 7 64 >"$out/$scenario-48-64.json"
done

"${PYTHON:-.venv/bin/python}" verify/compare_vllm.py "$out"/*.json 2>/dev/null
