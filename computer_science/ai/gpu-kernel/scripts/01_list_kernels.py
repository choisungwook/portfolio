# /// script
# requires-python = ">=3.11"
# dependencies = ["torch"]
# ///
"""PyTorch 연산 세 줄이 GPU 커널 몇 개를 launch하는지 torch.profiler로 나열한다."""

import torch
from torch.profiler import ProfilerActivity, profile

SIZE = 1024
ROW_LIMIT = 20


def require_cuda() -> None:
  """CUDA GPU가 없으면 이유를 알리고 끝낸다."""
  if not torch.cuda.is_available():
    raise SystemExit("CUDA GPU가 필요합니다. docs/setup.md의 사전 점검을 먼저 확인하세요.")


def run_ops(x: torch.Tensor, w: torch.Tensor) -> torch.Tensor:
  """행렬곱, 활성화, 합계를 차례로 실행한다. 줄마다 커널이 하나 이상 launch된다."""
  y = x @ w
  y = torch.relu(y)
  return y.sum()


def main() -> None:
  """첫 실행 비용을 빼기 위해 한 번 돌린 뒤 두 번째 실행을 프로파일링해 표로 출력한다."""
  require_cuda()
  x = torch.randn(SIZE, SIZE, device="cuda")
  w = torch.randn(SIZE, SIZE, device="cuda")
  run_ops(x, w)
  torch.cuda.synchronize()
  with profile(activities=[ProfilerActivity.CPU, ProfilerActivity.CUDA]) as prof:
    run_ops(x, w)
    torch.cuda.synchronize()
  print(prof.key_averages().table(sort_by="self_cuda_time_total", row_limit=ROW_LIMIT))


if __name__ == "__main__":
  main()
