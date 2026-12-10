# /// script
# requires-python = ">=3.11"
# dependencies = ["huggingface_hub==1.3.0"]
# ///
"""Hugging Face 모델의 config.json만 내려받아 레이어 구성을 표로 출력한다."""

import json
import sys

from huggingface_hub import hf_hub_download

EXPERT_COUNT_KEYS = ("num_local_experts", "num_experts", "n_routed_experts")
COLUMNS = ("model", "architecture", "blocks", "d_model", "heads(q/kv)", "ffn", "experts", "top_k", "ffn_dim", "act")


def load_config(repo_id: str) -> dict:
  """repo_id의 config.json을 내려받아 dict로 반환한다."""
  path = hf_hub_download(repo_id, "config.json")
  with open(path, encoding="utf-8") as file:
    return json.load(file)


def expert_count(config: dict) -> int | None:
  """config에서 expert 개수를 찾는다. dense 모델이면 None을 반환한다."""
  for key in EXPERT_COUNT_KEYS:
    if key in config:
      return config[key]
  return None


def summarize(repo_id: str, config: dict) -> dict:
  """config 한 건을 표의 한 행(dict)으로 요약한다."""
  experts = expert_count(config)
  heads = config.get("num_attention_heads")
  kv_heads = config.get("num_key_value_heads", heads)
  return {
    "model": repo_id,
    "architecture": config["architectures"][0],
    "blocks": config["num_hidden_layers"],
    "d_model": config["hidden_size"],
    "heads(q/kv)": f"{heads}/{kv_heads}",
    "ffn": "MoE" if experts else "dense",
    "experts": experts or "-",
    "top_k": config.get("num_experts_per_tok", "-"),
    "ffn_dim": config.get("moe_intermediate_size", config.get("intermediate_size")),
    "act": config.get("hidden_act", "-"),
  }


def print_table(rows: list[dict]) -> None:
  """행 목록을 열 너비를 맞춘 표로 출력한다."""
  widths = {column: max(len(column), *(len(str(row[column])) for row in rows)) for column in COLUMNS}
  print("  ".join(column.ljust(widths[column]) for column in COLUMNS))
  for row in rows:
    print("  ".join(str(row[column]).ljust(widths[column]) for column in COLUMNS))


def main() -> None:
  """인자로 받은 repo_id마다 config를 요약해 출력한다."""
  repo_ids = sys.argv[1:]
  if not repo_ids:
    sys.exit("usage: inspect_config.py <repo_id> [<repo_id> ...]")
  print_table([summarize(repo_id, load_config(repo_id)) for repo_id in repo_ids])


if __name__ == "__main__":
  main()
