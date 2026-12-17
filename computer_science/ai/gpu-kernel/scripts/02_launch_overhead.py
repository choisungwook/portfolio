# /// script
# requires-python = ">=3.11"
# dependencies = ["torch"]
# ///
"""텐서 크기를 바꿔 가며 덧셈 커널 하나의 시간을 재서 launch 오버헤드의 바닥을 찾는다."""

import time

import torch

SIZES = [1, 1_000, 100_000, 1_000_000, 10_000_000, 50_000_000]
REPEATS = 1000


def require_cuda() -> None:
  """CUDA GPU가 없으면 이유를 알리고 끝낸다."""
  if not torch.cuda.is_available():
    raise SystemExit("CUDA GPU가 필요합니다. docs/setup.md의 사전 점검을 먼저 확인하세요.")


def measure(x: torch.Tensor) -> tuple[float, float]:
  """덧셈을 REPEATS번 실행해 (CPU가 launch에 쓴 시간, 동기화까지 포함한 시간)을 호출당 µs로 돌려준다."""
  torch.cuda.synchronize()
  start = time.perf_counter()
  for _ in range(REPEATS):
    x.add_(1.0)
  launched = time.perf_counter()
  torch.cuda.synchronize()
  finished = time.perf_counter()
  return (launched - start) / REPEATS * 1e6, (finished - start) / REPEATS * 1e6


def main() -> None:
  """크기별로 한 번 예열한 뒤 측정값을 표로 출력한다."""
  require_cuda()
  print(f"{'elements':>12} {'launch_us':>10} {'total_us':>10}")
  for size in SIZES:
    x = torch.zeros(size, device="cuda")
    measure(x)
    launch_us, total_us = measure(x)
    print(f"{size:>12} {launch_us:>10.2f} {total_us:>10.2f}")


if __name__ == "__main__":
  main()
