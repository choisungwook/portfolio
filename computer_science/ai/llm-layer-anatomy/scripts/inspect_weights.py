# /// script
# requires-python = ">=3.11"
# dependencies = ["huggingface_hub==1.3.0"]
# ///
"""safetensors 헤더만 읽어 레이어 종류별 parameter 수와 MoE의 active parameter를 계산한다."""

import math
import re
import sys
from collections import defaultdict

from huggingface_hub import get_safetensors_metadata
from inspect_config import expert_count, load_config

# 위에서부터 먼저 맞는 규칙이 적용된다. router 규칙이 expert 규칙보다 앞에 있어야 한다.
LAYER_RULES = (
  ("embedding", r"embed_tokens"),
  ("lm_head", r"^lm_head"),
  ("attention", r"self_attn"),
  ("router", r"(router|\.gate\.weight$|\.gate\.e_score)"),
  ("shared_expert", r"shared_experts"),
  ("expert", r"(block_sparse_moe|\.experts\.)"),
  ("ffn", r"\.mlp\."),
  ("norm", r"norm"),
)


def classify(tensor_name: str) -> str:
  """tensor 이름을 레이어 종류로 분류한다."""
  for kind, pattern in LAYER_RULES:
    if re.search(pattern, tensor_name):
      return kind
  return "other"


def collect_tensors(repo_id: str) -> dict[str, list[int]]:
  """repo의 모든 safetensors 헤더에서 {tensor 이름: shape}를 모은다."""
  metadata = get_safetensors_metadata(repo_id)
  tensors = {}
  for file_metadata in metadata.files_metadata.values():
    for name, info in file_metadata.tensors.items():
      tensors[name] = info.shape
  return tensors


def count_by_kind(tensors: dict[str, list[int]]) -> dict[str, list[int]]:
  """레이어 종류별 [tensor 개수, parameter 수]를 집계한다."""
  counts = defaultdict(lambda: [0, 0])
  for name, shape in tensors.items():
    kind = classify(name)
    counts[kind][0] += 1
    counts[kind][1] += math.prod(shape)
  return counts


def print_first_block(tensors: dict[str, list[int]]) -> None:
  """첫 번째 block의 tensor 이름과 shape를 출력한다. expert가 여러 개면 0번만 보여 준다."""
  print("== block 0의 tensor ==")
  for name in sorted(tensors):
    if ".layers.0." in name and not re.search(r"experts\.[1-9]", name):
      print(f"{classify(name):14s} {name}  {tensors[name]}")


def print_counts(counts: dict[str, list[int]]) -> int:
  """종류별 집계를 출력하고 전체 parameter 수를 반환한다."""
  total = sum(params for _, params in counts.values())
  print("\n== 레이어 종류별 parameter ==")
  print(f"{'kind':14s} {'tensors':>8s} {'params':>16s} {'share':>7s}")
  for kind, (tensor_count, params) in sorted(counts.items(), key=lambda item: -item[1][1]):
    print(f"{kind:14s} {tensor_count:8d} {params:16,d} {params / total:7.1%}")
  print(f"{'total':14s} {'':8s} {total:16,d}")
  return total


def print_active_params(config: dict, counts: dict[str, list[int]], total: int) -> None:
  """MoE 모델이면 토큰 하나가 통과하는 parameter 수(active)를 계산해 출력한다."""
  experts = expert_count(config)
  if not experts:
    print("\ndense FFN 모델이라 모든 parameter가 토큰마다 계산에 참여한다.")
    return
  top_k = config["num_experts_per_tok"]
  expert_params = counts["expert"][1]
  active = total - expert_params + expert_params * top_k // experts
  print(f"\nexperts={experts}, top_k={top_k}")
  print(f"active params per token = total - expert + expert * {top_k}/{experts} = {active:,d} ({active / total:.1%} of total)")


def main() -> None:
  """repo_id 하나의 가중치 구조를 헤더만으로 분석해 출력한다."""
  if len(sys.argv) != 2:
    sys.exit("usage: inspect_weights.py <repo_id>")
  repo_id = sys.argv[1]
  tensors = collect_tensors(repo_id)
  counts = count_by_kind(tensors)
  print_first_block(tensors)
  total = print_counts(counts)
  print_active_params(load_config(repo_id), counts, total)


if __name__ == "__main__":
  main()
