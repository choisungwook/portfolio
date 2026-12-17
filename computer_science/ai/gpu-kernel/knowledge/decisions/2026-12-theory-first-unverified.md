---
type: Decision
title: 실습 없이 이론과 실습 자료만 먼저 쓰고, 측정값 자리는 가설로 둔다
description: GPU가 없는 세션에서 작성해 스크립트와 수치가 검증되지 않았다는 사실과, 문서가 근거로 삼은 범위
tags: [gpu, cuda, pytorch, vllm, handson]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-17T00:00:00Z }
sources:
  - id: cuda-graphs-blog
    resource: https://developer.nvidia.com/blog/cuda-graphs/
    title: Getting Started with CUDA Graphs
  - id: pytorch-cuda
    resource: https://docs.pytorch.org/docs/stable/notes/cuda.html
    title: PyTorch CUDA semantics
  - id: vllm-compile
    resource: https://docs.vllm.ai/en/latest/design/torch_compile.html
    title: vLLM torch.compile integration
---

## 결정

- 이 workspace는 이론 문서, 실습 스크립트, 측정 절차만 두고 실행 결과는 넣지 않는다. 루트 README 목차에는 `(실습안함)`으로 표시한다.
- `docs/2-handson-plan.md`의 수치는 모두 실행 전 가설이다. 실습을 진행하면 가설 칸을 지우지 않고 실측 칸을 채운다.
- 이론 문서의 수치와 동작 설명은 공식 문서에서 확인한 것만 각주 번호를 붙여 쓴다.

## 이유

작성한 세션에 GPU가 없었고, 사용자가 실습은 하지 않고 이론과 실습할 때 쓸 자료만 만들기로 정했다. 스크립트는 `ruff check`, `ruff format --check`, `python -m py_compile`만 통과했고 GPU에서 실행한 적이 없으므로, 첫 실행에서 API 차이로 실패할 수 있다.

공식 문서로 확인하지 못해 가설로만 둔 내용이 있다. TorchInductor가 pointwise 연산을 Triton 커널 하나로 합친다는 설명은 PyTorch 문서 페이지를 읽지 못해 확인하지 못했고, `docs/2-handson-plan.md` 3단계의 profiler 출력으로 확인하도록 했다. PyTorch에서 연산 하나를 보내는 고정 비용의 크기도 확인된 출처가 없다. NVIDIA 블로그의 3.8µs는 Tesla V100, CUDA 10.1에서 C API로 잰 값이다[^cuda-graphs-blog].

PyTorch 문서는 2.15 기준이고 CUDA graph API는 beta다[^pytorch-cuda]. vLLM 문서는 버전 표기가 없는 latest 페이지(2026-11)를 읽었다[^vllm-compile]. 실습 시점의 버전에서 옵션 이름을 다시 확인한다.
