# /// script
# requires-python = ">=3.11"
# dependencies = ["torch"]
# ///
"""작은 커널 수백 개로 된 계산을 eager와 CUDA graph replay로 실행해 호출당 시간을 비교한다."""

import time
from collections.abc import Callable

import torch

HIDDEN = 256
LAYERS = 100
BATCH_SIZES = [1, 64, 4096]
REPEATS = 200
WARMUP_ITERATIONS = 3


def require_cuda() -> None:
  """CUDA GPU가 없으면 이유를 알리고 끝낸다."""
  if not torch.cuda.is_available():
    raise SystemExit("CUDA GPU가 필요합니다. docs/setup.md의 사전 점검을 먼저 확인하세요.")


def chain(x: torch.Tensor, weight: torch.Tensor) -> torch.Tensor:
  """행렬곱과 tanh를 LAYERS번 반복한다. 커널을 LAYERS의 두 배 이상 launch한다."""
  for _ in range(LAYERS):
    x = torch.tanh(x @ weight)
  return x


def warm_up(static_input: torch.Tensor, weight: torch.Tensor) -> None:
  """capture 전에 side stream에서 eager로 몇 번 실행한다. PyTorch 문서가 요구하는 절차다."""
  stream = torch.cuda.Stream()
  stream.wait_stream(torch.cuda.current_stream())
  with torch.cuda.stream(stream):
    for _ in range(WARMUP_ITERATIONS):
      chain(static_input, weight)
  torch.cuda.current_stream().wait_stream(stream)


def capture(static_input: torch.Tensor, weight: torch.Tensor) -> tuple[torch.cuda.CUDAGraph, torch.Tensor]:
  """chain의 커널 launch 순서를 graph로 기록하고 (graph, 출력 텐서)를 돌려준다."""
  warm_up(static_input, weight)
  graph = torch.cuda.CUDAGraph()
  with torch.cuda.graph(graph):
    static_output = chain(static_input, weight)
  return graph, static_output


def time_per_call(fn: Callable[[], object]) -> float:
  """fn을 REPEATS번 실행한 호출당 시간을 µs로 돌려준다."""
  torch.cuda.synchronize()
  start = time.perf_counter()
  for _ in range(REPEATS):
    fn()
  torch.cuda.synchronize()
  return (time.perf_counter() - start) / REPEATS * 1e6


def compare(batch: int, weight: torch.Tensor) -> None:
  """배치 크기 하나에서 eager와 replay의 시간을 재고, 두 결과가 같은지 확인해 한 줄로 출력한다."""
  static_input = torch.randn(batch, HIDDEN, device="cuda")
  graph, static_output = capture(static_input, weight)
  eager_us = time_per_call(lambda: chain(static_input, weight))
  replay_us = time_per_call(graph.replay)
  same = torch.allclose(chain(static_input, weight), static_output, atol=1e-5)
  print(f"{batch:>6} {eager_us:>10.1f} {replay_us:>10.1f} {eager_us / replay_us:>8.2f} {same!s:>6}")


def main() -> None:
  """배치 크기별 비교 표를 출력한다."""
  require_cuda()
  weight = torch.randn(HIDDEN, HIDDEN, device="cuda") / HIDDEN**0.5
  print(f"{'batch':>6} {'eager_us':>10} {'replay_us':>10} {'speedup':>8} {'same':>6}")
  for batch in BATCH_SIZES:
    compare(batch, weight)


if __name__ == "__main__":
  main()
