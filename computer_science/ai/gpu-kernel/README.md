# (실습안함) GPU 커널 이론: launch 비용, fusion, CUDA graph

이 핸즈온은 아직 실습하지 않은 단계입니다. 이론 문서와 실습에 쓸 스크립트, 측정 절차만 있고 측정 결과는 없습니다.

GPU에서 실행되는 함수인 커널을 CPU가 launch하는 비용이 어디서 생기는지, 그 비용을 줄이는 fusion과 CUDA graph가 각각 무엇을 포기하는지 정리합니다. vLLM의 `torch.compile`, piecewise CUDA graph, `--enforce-eager`가 이 원리 위에 있다는 점까지 연결합니다. [MLOps 공부 커리큘럼](../../../mlops/mlops-study-curriculum/)의 W3, W6, W9, W12가 공통으로 전제하는 이론입니다.

## 문서

| 번호 | 문서 | 내용 |
|---|---|---|
| 1 | [GPU 커널 이론](docs/1-gpu-kernel-theory.md) | 커널과 launch의 정의, launch 비용, LLM decode에서 비용이 드러나는 이유, 배치·fusion·CUDA graph 비교, vLLM의 사용 방식 |
| 2 | [실습 설계](docs/2-handson-plan.md) | 커널 목록 확인, launch 비용 측정, fusion 전후 비교, CUDA graph 배치별 비교, vLLM `--enforce-eager` 비교. 단계별 가설과 채울 표 |
| - | [setup](docs/setup.md) | GPU 사전 점검, vLLM 가상환경, 정리 |

## 스크립트

| 파일 | 하는 일 |
|---|---|
| [01_list_kernels.py](scripts/01_list_kernels.py) | 연산 세 줄이 launch하는 커널을 `torch.profiler`로 나열 |
| [02_launch_overhead.py](scripts/02_launch_overhead.py) | 텐서 크기별 덧셈 커널의 launch 시간과 전체 시간 측정 |
| [03_fusion.py](scripts/03_fusion.py) | pointwise 연산 다섯 개의 eager와 `torch.compile` 비교 |
| [04_cuda_graph.py](scripts/04_cuda_graph.py) | 배치 크기별 eager와 CUDA graph replay 비교 |
