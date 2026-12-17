# /// script
# requires-python = ">=3.11"
# dependencies = ["torch"]
# ///
"""pointwise 연산 다섯 개를 eager와 torch.compile로 실행해 커널 목록과 시간을 비교한다."""

import time
from collections.abc import Callable

import torch
from torch.profiler import ProfilerActivity, profile

ELEMENTS = 10_000_000
REPEATS = 200
ROW_LIMIT = 12

TensorFn = Callable[[torch.Tensor], torch.Tensor]


def require_cuda() -> None:
  """CUDA GPU가 없으면 이유를 알리고 끝낸다."""
  if not torch.cuda.is_available():
    raise SystemExit("CUDA GPU가 필요합니다. docs/setup.md의 사전 점검을 먼저 확인하세요.")


def pointwise_chain(x: torch.Tensor) -> torch.Tensor:
  """원소별 연산 다섯 개(mul, add, sin, mul, relu)를 이어 붙인다."""
  return torch.relu(torch.sin(x * 2.0 + 1.0) * x)


def time_per_call(fn: TensorFn, x: torch.Tensor) -> float:
  """fn을 REPEATS번 실행한 호출당 시간을 µs로 돌려준다."""
  torch.cuda.synchronize()
  start = time.perf_counter()
  for _ in range(REPEATS):
    fn(x)
  torch.cuda.synchronize()
  return (time.perf_counter() - start) / REPEATS * 1e6


def report(name: str, fn: TensorFn, x: torch.Tensor) -> None:
  """예열 뒤 한 번 실행한 커널 목록과 호출당 시간을 출력한다."""
  for _ in range(3):
    fn(x)
  torch.cuda.synchronize()
  with profile(activities=[ProfilerActivity.CPU, ProfilerActivity.CUDA]) as prof:
    fn(x)
    torch.cuda.synchronize()
  print(f"== {name}: {time_per_call(fn, x):.1f} us/call")
  print(prof.key_averages().table(sort_by="self_cuda_time_total", row_limit=ROW_LIMIT))


def main() -> None:
  """같은 함수를 eager와 컴파일 두 방식으로 보고한다."""
  require_cuda()
  x = torch.randn(ELEMENTS, device="cuda")
  report("eager", pointwise_chain, x)
  report("torch.compile", torch.compile(pointwise_chain), x)


if __name__ == "__main__":
  main()
