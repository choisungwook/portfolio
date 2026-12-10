# /// script
# requires-python = ">=3.11"
# dependencies = ["torch==2.15.0", "transformers==5.27.0", "psutil==7.1.3"]
#
# [[tool.uv.index]]
# name = "pytorch-cpu"
# url = "https://download.pytorch.org/whl/cpu"
# explicit = true
#
# [tool.uv.sources]
# torch = { index = "pytorch-cpu" }
# ///
"""MoE 모델을 CPU에 올려 router가 고르는 expert와 top-k에 따른 생성 속도를 관측한다."""

import time
from collections import Counter

import psutil
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL_ID = "ibm-granite/granite-3.0-1b-a400m-instruct"
PROMPTS = {
  "code": "def quicksort(arr):\n    if len(arr) <= 1:\n        return arr\n    pivot = arr[0]\n",
  "prose": "The river had been rising for three days when the villagers finally decided to leave.",
}
SPEED_PROMPT = "Explain what a load balancer does."
OBSERVED_LAYERS = (0, 12, 23)
TOP_K_SWEEP = (1, 2, 4, 8, 16, 32)
NEW_TOKENS = 48


def find_routers(model: torch.nn.Module) -> list[torch.nn.Module]:
  """모델에서 block 순서대로 MoE router 모듈을 찾아 반환한다."""
  return [module for name, module in model.named_modules() if name.endswith("block_sparse_moe.router")]


def record_routing(model: torch.nn.Module, tokenizer: AutoTokenizer, prompt: str) -> dict[int, torch.Tensor]:
  """prompt를 한 번 forward하면서 layer별로 선택된 expert index (토큰 수, top_k)를 기록한다."""
  selected = {}
  hooks = []
  for layer_index, router in enumerate(find_routers(model)):
    hooks.append(router.register_forward_hook(lambda _m, _in, output, i=layer_index: selected.__setitem__(i, output[2])))
  with torch.no_grad():
    model(**tokenizer(prompt, return_tensors="pt"))
  for hook in hooks:
    hook.remove()
  return selected


def print_routing(model: torch.nn.Module, tokenizer: AutoTokenizer) -> None:
  """prompt 종류별로 관측 layer에서 많이 선택된 expert 5개와 선택 비율을 출력한다."""
  print("== router가 고른 expert (layer별 상위 5개, 괄호는 전체 선택 중 비율) ==")
  for label, prompt in PROMPTS.items():
    selected = record_routing(model, tokenizer, prompt)
    token_count, top_k = selected[0].shape
    print(f"[{label}] tokens={token_count}, top_k={top_k}")
    for layer_index in OBSERVED_LAYERS:
      counter = Counter(selected[layer_index].flatten().tolist())
      top5 = ", ".join(f"e{expert}({count / (token_count * top_k):.0%})" for expert, count in counter.most_common(5))
      print(f"  layer {layer_index:2d}: used {len(counter):2d}/32 experts | {top5}")


def set_top_k(model: torch.nn.Module, top_k: int) -> None:
  """모든 router의 top_k를 바꾼다. 가중치는 바뀌지 않는다."""
  for router in find_routers(model):
    router.top_k = top_k


def measure_generation(model: torch.nn.Module, tokenizer: AutoTokenizer) -> tuple[float, str]:
  """고정 길이로 greedy 생성해 (초당 생성 토큰 수, 생성 텍스트)를 반환한다."""
  messages = [{"role": "user", "content": SPEED_PROMPT}]
  inputs = tokenizer.apply_chat_template(messages, add_generation_prompt=True, return_tensors="pt", return_dict=True)
  started = time.perf_counter()
  with torch.no_grad():
    output = model.generate(**inputs, max_new_tokens=NEW_TOKENS, min_new_tokens=NEW_TOKENS, do_sample=False)
  elapsed = time.perf_counter() - started
  text = tokenizer.decode(output[0, inputs["input_ids"].shape[1] :], skip_special_tokens=True)
  return NEW_TOKENS / elapsed, text


def print_top_k_sweep(model: torch.nn.Module, tokenizer: AutoTokenizer) -> None:
  """top_k를 바꿔 가며 생성 속도, 프로세스 메모리, 생성 결과 앞부분을 출력한다."""
  print(f"\n== top_k sweep (greedy, {NEW_TOKENS} new tokens, threads={torch.get_num_threads()}) ==")
  print(f"{'top_k':>5s} {'tok/s':>7s} {'RSS(GiB)':>9s}  text")
  measure_generation(model, tokenizer)
  for top_k in TOP_K_SWEEP:
    set_top_k(model, top_k)
    tokens_per_second, text = measure_generation(model, tokenizer)
    rss = psutil.Process().memory_info().rss / 2**30
    print(f"{top_k:5d} {tokens_per_second:7.2f} {rss:9.2f}  {text[:70]!r}")


def main() -> None:
  """모델을 float32로 CPU에 올린 뒤 라우팅 관측과 top_k sweep을 차례로 실행한다."""
  tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
  model = AutoModelForCausalLM.from_pretrained(MODEL_ID, dtype=torch.float32)
  model.eval()
  print_routing(model, tokenizer)
  print_top_k_sweep(model, tokenizer)


if __name__ == "__main__":
  main()
