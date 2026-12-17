# 2. GPU 커널 실습 설계: launch 비용 측정과 fusion, CUDA graph 비교

이 문서는 [1. GPU 커널 이론](1-gpu-kernel-theory.md)의 설명을 측정으로 확인하는 절차입니다. 아직 실행하지 않은 설계 단계라서 출력 예시는 없고, 단계마다 실행 전 가설과 채울 표를 둡니다. 실행한 뒤에는 가설 칸을 그대로 두고 실측 칸에 실제 수치를 채우며, 가설과 다르게 나온 항목은 원인을 함께 적습니다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 커널 launch의 고정 비용을 재고, fusion과 CUDA graph가 그 비용을 얼마나 줄이는지 비교 |
| 쓰는 도구 | `torch.profiler`, `torch.compile`, `torch.cuda.CUDAGraph`, vLLM, `vllm bench serve` |
| 입력 | 텐서 원소 수, 배치 크기, `--enforce-eager` 유무 |
| 작업 | 1~5단계 |
| 달성할 것 | launch 비용이 지배하는 텐서 크기 구간, CUDA graph의 배치 크기별 speedup, `--enforce-eager`가 ITL에 주는 영향을 수치로 확보 |

환경 준비는 [setup.md](setup.md)를 따릅니다. 아래 명령은 모두 저장소 루트에서 `cd computer_science/ai/gpu-kernel`로 이동한 위치에서 실행합니다. 스크립트는 PEP 723 머리로 의존성을 선언하므로 `uv run`이 `torch`를 임시 환경에 설치해 실행합니다.

## 실습

### 1. 연산 세 줄이 launch하는 커널 목록 확인

행렬곱, `relu`, `sum` 세 줄을 실행하고 `torch.profiler`가 기록한 커널을 나열합니다. Python 코드 한 줄과 GPU 커널이 어떻게 대응하는지 확인하는 단계입니다. 스크립트는 [01_list_kernels.py](../scripts/01_list_kernels.py)이고, 첫 실행 비용을 빼기 위해 한 번 실행한 뒤 두 번째 실행만 기록합니다.

```bash
uv run scripts/01_list_kernels.py
```

출력 표의 행은 이름으로 구분합니다. `aten::mm`처럼 `aten::`으로 시작하는 행은 CPU 쪽 PyTorch 연산이고, 그 연산이 launch한 커널의 시간이 `Self CUDA` 열에 함께 집계되므로 이 열이 0이 아니라는 것만으로 커널을 세면 중복됩니다. `aten::`이나 `cuda` 접두사가 없는 행이 GPU 커널이며, `cudaLaunchKernel` 행이 표시되면 그 `# of Calls`가 launch 횟수입니다. 3단계의 커널 수도 같은 기준으로 셉니다. 확인할 것은 세 가지입니다. 커널 이름이 Python 연산 이름과 다르다는 점, 연산 하나가 커널 하나에 대응하는지, 그리고 1024×1024 행렬곱 커널이 나머지 두 커널보다 얼마나 오래 걸리는지입니다.

| 항목 | 가설 | 실측 |
|---|---|---|
| GPU 커널 수 | 3개 이상(행렬곱, relu, sum) | 실행 전 |
| 가장 오래 걸리는 커널 | 행렬곱 | 실행 전 |

### 2. 텐서 크기별 덧셈 커널 시간으로 launch 비용의 바닥 측정

원소 수를 1개에서 5,000만 개까지 바꿔 가며 `x.add_(1.0)`을 1,000번 실행합니다. [02_launch_overhead.py](../scripts/02_launch_overhead.py)는 [두 시점](../scripts/02_launch_overhead.py#L21-L30)을 기록합니다. 반복문이 끝난 시점까지가 CPU가 launch에 쓴 시간(`launch_us`)이고, `torch.cuda.synchronize()`가 돌아온 시점까지가 GPU 계산까지 끝난 시간(`total_us`)입니다.

```bash
uv run scripts/02_launch_overhead.py
```

작은 크기에서는 `total_us`가 원소 수와 무관하게 일정할 것으로 예상합니다. 그 값이 이 환경에서 PyTorch 연산 하나를 보내는 고정 비용입니다. 원소 수가 커지면 `total_us`만 크기에 비례해 늘고 `launch_us`는 그대로일 것입니다. 두 값이 벌어지기 시작하는 크기가 launch 비용과 계산 비용이 같아지는 지점입니다.

| 항목 | 가설 | 실측 |
|---|---|---|
| 원소 1개일 때 `total_us` | 수 µs에서 수십 µs. C API 측정 사례(3.8µs)보다 큼 | 실행 전 |
| `total_us`가 늘기 시작하는 원소 수 | 10만~1,000만 사이 | 실행 전 |
| 큰 크기에서 `launch_us` | 작은 크기와 같은 수준 | 실행 전 |

`CUDA_LAUNCH_BLOCKING=1`을 붙여 한 번 더 실행하면 launch마다 동기화하므로 `launch_us`가 `total_us`와 같아집니다. 이 환경 변수가 측정용이 아닌 이유를 수치로 확인할 수 있습니다.

### 3. pointwise 연산 다섯 개의 fusion 전후 비교

원소 1,000만 개에 `relu(sin(x * 2 + 1) * x)`를 실행합니다. [03_fusion.py](../scripts/03_fusion.py)는 같은 함수를 eager와 `torch.compile` 두 방식으로 실행하고 커널 목록과 호출당 시간을 출력합니다. 컴파일은 첫 호출에서 일어나므로 스크립트가 세 번 예열한 뒤 측정합니다.

```bash
uv run scripts/03_fusion.py
```

eager 표에는 커널이 연산 수만큼 나오고, `torch.compile` 표에는 커널이 하나로 줄어들 것으로 예상합니다. 텐서가 커서 launch 비용은 무시할 수 있으므로, 여기서 나오는 시간 차이는 중간 텐서를 메모리에 쓰고 다시 읽는 횟수가 줄어든 효과입니다.

| 항목 | 가설 | 실측 |
|---|---|---|
| eager의 GPU 커널 수 | 5개 | 실행 전 |
| `torch.compile`의 GPU 커널 수 | 1개. 이름에 `triton`이 포함 | 실행 전 |
| 호출당 시간 비 | 컴파일 쪽이 2배 이상 빠름 | 실행 전 |

### 4. 배치 크기별 eager와 CUDA graph replay 비교

hidden 256짜리 행렬곱과 `tanh`를 100번 반복하는 계산을 배치 1, 64, 4096에서 실행합니다. [04_cuda_graph.py](../scripts/04_cuda_graph.py)는 PyTorch 문서의 절차대로 [side stream에서 예열](../scripts/04_cuda_graph.py#L32-L39)한 뒤 [graph를 기록](../scripts/04_cuda_graph.py#L42-L48)하고, eager 실행과 `graph.replay()`의 호출당 시간을 비교합니다. `same` 열은 두 방식의 결과가 같은지를 나타냅니다.

```bash
uv run scripts/04_cuda_graph.py
```

배치 1에서는 커널 200여 개가 모두 작아서 launch 비용이 대부분이므로 replay의 speedup이 가장 클 것입니다. 배치 4096에서는 커널 하나의 계산량이 커져 speedup이 1에 가까워질 것으로 예상합니다. 이 추세가 "CUDA graph는 작은 배치의 decode에 효과적이다"라는 설명의 근거입니다.

| 배치 | 가설(speedup) | 실측 eager_us | 실측 replay_us | 실측 speedup |
|---|---|---|---|---|
| 1 | 3배 이상 | 실행 전 | 실행 전 | 실행 전 |
| 64 | 1~3배 | 실행 전 | 실행 전 | 실행 전 |
| 4096 | 1에 가까움 | 실행 전 | 실행 전 | 실행 전 |

### 5. vLLM에서 `--enforce-eager` 유무에 따른 기동 시간과 ITL 비교

같은 소형 모델을 기본 설정과 `--enforce-eager`로 각각 띄우고, 동시 요청 1과 32에서 ITL을 비교합니다. 모델은 환경의 VRAM에 맞는 소형 모델을 고르며 아래는 예시입니다. 먼저 기본 설정으로 서버를 띄웁니다. 기동 로그에서 `torch.compile` 캐시 디렉터리와 CUDA graph capture 진행을 확인하고, 명령 실행부터 서버가 요청을 받기까지의 시간을 기록합니다.

```bash
.venv-vllm/bin/vllm serve Qwen/Qwen2.5-0.5B-Instruct --port 8000
```

다른 터미널에서 동시 요청 수를 1로 고정해 측정합니다. `--ignore-eos`로 출력 길이를 고정해야 두 구성의 ITL을 같은 조건에서 비교할 수 있습니다. 옵션의 의미는 [vllm bench 동작 원리](../../vllm-bench/docs/1-vllm-bench.md)에 있고, 옵션 이름은 설치한 버전의 `vllm bench serve --help`로 다시 확인합니다.

```bash
.venv-vllm/bin/vllm bench serve --base-url http://localhost:8000 --model Qwen/Qwen2.5-0.5B-Instruct \
  --dataset-name random --random-input-len 128 --random-output-len 256 --ignore-eos \
  --num-prompts 64 --max-concurrency 1
```

같은 명령을 `--num-prompts 320 --max-concurrency 32`로 바꿔 한 번 더 실행합니다. 그다음 서버를 `Ctrl+C`로 종료하고 `--enforce-eager`를 붙여 다시 띄운 뒤 두 측정을 반복합니다.

```bash
.venv-vllm/bin/vllm serve Qwen/Qwen2.5-0.5B-Instruct --port 8000 --enforce-eager
```

동시 요청 1에서는 launch 비용의 비중이 커서 `--enforce-eager` 쪽 ITL이 뚜렷하게 길고, 동시 요청 32에서는 차이가 줄어들 것으로 예상합니다. 측정 중 `nvidia-smi`의 GPU 사용률과 `top`의 vLLM 프로세스 CPU 사용률을 함께 기록하면 병목이 CPU 쪽에 있는지 판별할 수 있습니다.

| 구성 | 기동 시간 | ITL 평균(동시 1) | ITL 평균(동시 32) |
|---|---|---|---|
| 기본(`torch.compile` + CUDA graph) | 실행 전 | 실행 전 | 실행 전 |
| `--enforce-eager` | 실행 전. 기본보다 짧을 것으로 예상 | 실행 전. 기본보다 길 것으로 예상 | 실행 전. 차이가 줄 것으로 예상 |

## 부록. 실행할 때 확인할 것

- GPU 이름, 드라이버, PyTorch, vLLM 버전을 결과와 함께 기록합니다. launch 비용은 CPU 단일 코어 성능에도 좌우되므로 CPU 모델도 적습니다.
- WSL2는 GPU 호출이 가상화 계층을 한 번 더 거치므로 2단계의 고정 비용이 네이티브 Linux와 다를 수 있습니다. 두 환경에서 모두 잴 수 있으면 나란히 적습니다.
- 3단계에서 컴파일 결과의 커널 이름과 개수가 가설과 다르면 PyTorch 버전의 Inductor 동작이 달라진 것이므로 이론 문서의 fusion 설명을 함께 고칩니다.
