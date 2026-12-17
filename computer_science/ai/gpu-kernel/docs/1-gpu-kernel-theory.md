# 1. GPU 커널 이론: launch 비용, fusion, CUDA graph

GPU 커널은 GPU에서 실행되는 함수 하나입니다. PyTorch 코드 한 줄은 커널 하나 이상을 GPU에 보내고, LLM 서빙 엔진의 옵션 가운데 `torch.compile`, CUDA graph, `--enforce-eager`는 모두 "커널을 몇 개, 어떤 방식으로 보낼 것인가"를 정합니다. 이 문서는 커널을 보내는 비용이 어디서 생기고, 그 비용을 줄이는 방법이 각각 무엇을 포기하는지를 정리합니다. 실습은 아직 진행하지 않았으며, 측정 절차는 [2. 실습 설계](2-handson-plan.md)에 있습니다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | GPU 커널의 launch 비용을 구분하고, 커널 수를 줄이는 방법(fusion, CUDA graph)의 원리와 제약을 설명 |
| 쓰는 도구 | PyTorch(`torch.profiler`, `torch.compile`, `torch.cuda.CUDAGraph`), vLLM, `vllm bench serve` |
| 입력 | 텐서 크기, 연산 개수, 배치 크기, vLLM의 `--enforce-eager` 유무 |
| 작업 | [2. 실습 설계](2-handson-plan.md)의 1~5단계 |
| 달성할 것 | "배치가 작을 때 GPU 사용률이 낮은데도 느린 이유"를 커널 launch 비용으로 설명하고, 어느 조건에서 CUDA graph가 효과가 있는지 측정값으로 판단 |

## GPU 커널이 다루는 것과 다루지 않는 것

백엔드 개발에 빗대면 커널 launch는 함수 호출보다 원격 작업 큐에 작업을 넣는 일에 가깝습니다. CPU는 "이 함수를 이 인자로 실행하라"는 요청을 큐에 넣고 바로 돌아오며, 실제 계산은 GPU가 나중에 수행합니다. CUDA 문서도 kernel launch가 즉시 반환된다고 설명하고[2], PyTorch 문서는 GPU 연산이 기본적으로 비동기라고 적습니다[6]. 요청 하나를 보내는 데 고정 비용이 들기 때문에, 작업이 작을수록 계산보다 요청을 보내는 비용의 비중이 커집니다. 작은 RPC를 수백 번 호출하면 네트워크 왕복이 지배하는 것과 같은 구조입니다.

"커널"은 분야마다 다른 것을 가리키므로 경계를 먼저 정합니다. 이 문서의 커널은 아래 표의 첫 행만 뜻합니다.

| 이름 | 뜻 | 이 문서에서 |
|---|---|---|
| GPU 커널(CUDA kernel) | GPU에서 여러 스레드가 병렬로 실행하는 함수 | 다루는 대상 |
| OS 커널 | Linux 커널. 프로세스, 메모리, 장치를 관리 | 다루지 않음 |
| NVIDIA 커널 모듈 | OS 커널에 올라가는 GPU 드라이버(`nvidia.ko`) | 다루지 않음. 커리큘럼 W1의 주제 |
| convolution 커널 | CNN의 필터 가중치 | 다루지 않음 |

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| 커널 | GPU에서 실행되는 함수. CUDA 스레드 여러 개가 같은 코드를 서로 다른 데이터 위치에 대해 실행 | `x.add_(1.0)`이 launch하는 덧셈 커널 |
| thread, block, grid | 커널을 실행하는 스레드의 계층. 스레드가 모여 block, block이 모여 grid가 됨[1] | 덧셈 커널의 스레드들이 텐서의 원소를 나눠서 처리 |
| launch | CPU가 커널 실행 요청을 GPU로 보내는 동작. 비동기이며 즉시 반환 | `02_launch_overhead.py`의 `launch_us` 열 |
| stream | 커널 요청이 들어가는 작업 큐. 한 stream 안에서는 넣은 순서대로 실행[2] | PyTorch의 기본 stream, capture용 side stream |
| 동기화 | CPU가 GPU의 대기 중인 작업이 끝날 때까지 기다리는 동작 | `torch.cuda.synchronize()` |
| launch 오버헤드 | 커널 하나를 보내는 데 드는 CPU 쪽 고정 비용. 계산량과 무관 | 원소 1개짜리 덧셈의 호출당 시간 |
| fusion | 연속한 연산 여러 개를 커널 하나로 합치는 최적화 | `03_fusion.py`의 `torch.compile` 결과 |
| CUDA graph | 커널 launch 순서를 한 번 기록해 두고 launch 한 번으로 재생하는 기능 | `04_cuda_graph.py`의 `graph.replay()` |
| eager 실행 | Python 코드가 실행되는 순서대로 커널을 하나씩 launch하는 PyTorch 기본 방식 | vLLM의 `--enforce-eager` |
| lazy loading | 커널 코드를 처음 쓸 때 GPU에 올리는 CUDA 동작 | 스크립트가 측정 전에 예열하는 이유 |

## 커널 launch 한 번의 비용

PyTorch에서 `y = x @ w` 한 줄이 실행되면 Python 인터프리터, PyTorch의 연산 dispatch, CUDA 런타임과 드라이버를 차례로 거쳐 커널 요청이 stream에 들어갑니다. 이 경로는 전부 CPU에서 실행되고, 텐서가 원소 1개든 1억 개든 거의 같은 시간이 듭니다. 반대로 GPU가 커널을 실행하는 시간은 데이터 크기에 비례합니다. 그래서 한 연산의 시간은 "고정 비용 + 크기에 비례하는 비용"으로 나뉘고, 텐서가 작아질수록 고정 비용만 남습니다.

고정 비용의 크기는 NVIDIA의 측정 사례로 감을 잡을 수 있습니다. Tesla V100과 CUDA 10.1에서 실행 시간이 2.9µs인 짧은 커널을 반복 launch한 실험에서, launch마다 동기화하면 커널당 9.6µs, 동기화 없이 연달아 launch하면 3.8µs, CUDA graph로 묶으면 3.4µs가 걸렸습니다[5]. 커널 자체보다 보내는 비용이 더 큰 구간이 실제로 존재한다는 뜻입니다. 이 수치는 C로 CUDA API를 직접 호출한 결과이고, PyTorch는 그 위에 Python과 dispatch 비용이 더해지므로 호출당 비용이 더 큽니다. 얼마나 더 큰지는 실습 2단계에서 직접 잽니다.

비동기 실행은 측정에도 영향을 줍니다. 동기화 없이 `time.perf_counter()`로 잰 시간은 CPU가 요청을 큐에 넣는 데 걸린 시간일 뿐, GPU 계산이 끝난 시간이 아닙니다. PyTorch 문서는 정확한 측정을 위해 `torch.cuda.synchronize()`를 호출하거나 `torch.cuda.Event`를 쓰라고 안내합니다[6]. 디버깅할 때는 `CUDA_LAUNCH_BLOCKING=1`로 launch마다 동기화하게 만들 수 있는데[2], 이렇게 하면 위 사례의 9.6µs 쪽 비용 구조가 되므로 성능 측정에는 쓰지 않습니다.

## LLM 서빙에서 launch 비용이 드러나는 이유

LLM의 decode 단계는 토큰 하나를 만들 때마다 모든 레이어를 한 번씩 통과합니다. 레이어마다 normalization, linear, attention, activation 연산이 반복되므로 토큰 하나에 필요한 커널 수는 레이어 수에 비례해 늘어납니다. 그런데 decode의 입력은 요청당 토큰 하나라서 배치가 작으면 커널 하나하나의 계산량이 작습니다. 계산량이 작은 커널을 많이 보내는 워크로드는 launch 비용의 비중이 가장 커지는 조건입니다.

이 상황에서는 GPU 사용률이 낮은데도 토큰 간 지연(ITL)이 줄지 않는 현상이 나타납니다. GPU는 커널을 금방 끝내고 다음 요청을 기다리는데, CPU의 Python 스레드 하나가 커널을 차례로 보내느라 따라가지 못하기 때문입니다. 병목이 GPU가 아니라 CPU 단일 스레드에 있으므로 더 좋은 GPU로 바꿔도 개선되지 않습니다. 반대로 prefill이나 큰 배치에서는 커널 하나의 계산량이 커서 launch 비용이 묻히고, 메모리 대역폭이 병목이 됩니다. 이 구분은 커리큘럼 W3의 roofline 분석과 이어집니다.

## 커널 수와 launch 비용을 줄이는 방법 비교

launch 비용을 줄이는 방법은 세 가지이고, 서로 대체재가 아니라 함께 쓰입니다.

| 방법 | 줄이는 것 | 포기하는 것 | 대표 예 |
|---|---|---|---|
| 배치 키우기 | 커널당 처리하는 요청 수를 늘려 요청 하나가 부담하는 launch 비용을 나눔 | 요청이 모일 때까지의 대기, 메모리 | continuous batching |
| fusion | 연속한 연산을 커널 하나로 합쳐 커널 수와 중간 결과의 메모리 왕복을 줄임 | 컴파일 시간, 디버깅 편의 | `torch.compile`, TensorRT 엔진 빌드 |
| CUDA graph | 커널 수는 그대로 두고, launch 순서를 기록해 launch 한 번으로 재생 | 동적 shape, 동적 제어 흐름 | `torch.cuda.CUDAGraph`, vLLM 기본 동작 |

fusion은 커널 수 자체를 줄입니다. `relu(sin(x * 2 + 1) * x)`를 eager로 실행하면 연산마다 커널이 하나씩 launch되고, 연산 사이의 중간 텐서가 매번 GPU 메모리에 쓰였다가 다시 읽힙니다. 이 식을 커널 하나로 합치면 launch 횟수가 줄 뿐 아니라 원소 하나를 한 번만 읽고 한 번만 쓰므로 메모리 대역폭 사용도 줄어듭니다. 따라서 fusion은 텐서가 큰 경우에도 효과가 있고, 이 점이 CUDA graph와 다릅니다. PyTorch의 `torch.compile`은 기본 backend인 `inductor`로 이 일을 합니다[7]. flash attention처럼 사람이 직접 작성한 fused 커널이나, 가중치를 읽으면서 dequantize까지 처리하는 양자화 커널(커리큘럼 W6)도 같은 원리입니다.

CUDA graph는 커널을 합치지 않고 보내는 방식을 바꿉니다. CUDA 문서는 graph를 이용한 작업 제출을 definition, instantiation, execution 세 단계로 나누고, 준비 작업의 대부분을 instantiation에서 미리 끝내므로 stream에 하나씩 넣을 때보다 CPU launch 비용이 줄어든다고 설명합니다[3]. PyTorch 문서의 표현으로는 "eager 실행의 동적 유연성을 내주고 CPU 오버헤드를 크게 줄이는" 교환입니다[6]. 재생할 때는 Python 코드도, PyTorch dispatch도 실행되지 않습니다.

대가는 분명합니다. graph는 기록할 때와 같은 메모리 주소를 읽고 쓰므로 새 입력은 기록에 쓴 입력 텐서에 복사해 넣어야 하고, 동적 shape, 데이터에 따라 달라지는 제어 흐름, `.item()`처럼 CPU와 GPU를 동기화하는 연산은 기록 구간에 넣을 수 없습니다[6]. graph를 만드는 비용도 있습니다. 앞의 NVIDIA 사례에서 graph 생성과 instantiation에 약 400µs가 들었고, 같은 graph를 충분히 여러 번 재사용해야 이득이라고 적고 있습니다[5]. PyTorch의 CUDA graph API는 2.15 기준으로도 beta 표기가 붙어 있습니다[6].

`torch.compile`의 mode는 두 방법의 조합을 고르는 옵션입니다. `reduce-overhead`는 CUDA graph로 Python 오버헤드를 줄이는 mode이고 작은 배치에 유용하다고 문서에 적혀 있으며, `max-autotune`은 GPU에서 CUDA graph를 기본으로 켭니다[7].

## vLLM이 이 원리를 쓰는 방식

vLLM은 두 방법을 모두 기본으로 씁니다. V1 아키텍처에서 `torch.compile`은 기본으로 켜져 있고, 컴파일 결과는 `~/.cache/vllm/torch_compile_cache` 아래에 캐시됩니다. 컴파일은 요청을 받기 전에 모두 끝나며 요청이 새 컴파일을 일으키지 않는다고 문서가 보장합니다[9].

CUDA graph는 모델 전체가 아니라 조각 단위로 기록합니다. vLLM은 계산 그래프를 attention 연산 기준으로 나누고, attention 사이의 구간만 graph로 기록하며 attention 자체는 eager로 실행합니다[9]. vLLM은 이 방식을 piecewise cudagraph라고 부릅니다. graph는 shape이 고정이어야 하므로 배치 크기별로 따로 기록해야 하는데, 기록할 크기는 vLLM이 정하고 `--compilation-config '{"cudagraph_capture_sizes": [1, 2, 4, 8]}'`처럼 직접 지정할 수도 있습니다[9]. 기동 시간이 길어지는 이유와 그 뒤에 남는 첫 실행 비용은 [vLLM 워밍업 설계](../../vllm-warmup/docs/1-vllm-warmup.md)에서 다룹니다.

`--enforce-eager`는 이 두 가지를 모두 끄는 옵션입니다. 문서는 이 옵션이 `torch.compile`과 CUDA graph를 함께 비활성화하며 `-cc.mode=none -cc.cudagraph_mode=none`과 같다고 설명합니다[10]. 기동은 빨라지지만 decode에서 launch 비용을 그대로 부담합니다. 디버깅이나 기동 시간이 중요한 개발 환경에서 쓰고, 그 비용이 얼마인지는 실습 5단계에서 잽니다.

## 첫 실행 비용과 측정 주의점

커널은 처음 launch할 때 추가 비용이 듭니다. CUDA의 lazy loading은 CUDA 모듈을 필요해질 때까지 올리지 않는 기능으로, CUDA 11.7에 도입되어 Linux는 12.2부터, Windows는 12.3부터 기본으로 켜져 있습니다. 프로그램 초기화는 빨라지지만, 문서가 경고하듯 모듈 초기화가 측정 구간 안으로 들어와 성능 측정을 왜곡할 수 있습니다[4]. `CUDA_MODULE_LOADING=EAGER`로 끌 수 있습니다. 이 workspace의 스크립트는 환경 변수를 바꾸는 대신 측정 전에 같은 연산을 먼저 실행해 예열합니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| Python 인터프리터 | 모델 코드를 한 줄씩 실행. eager에서는 연산마다 이 경로를 통과 |
| PyTorch dispatcher | 텐서의 device와 dtype에 맞는 구현을 골라 호출 |
| TorchInductor | `torch.compile`의 기본 backend. 연산 그래프를 받아 fused 커널을 생성 |
| CUDA 런타임과 드라이버 | launch 요청을 stream에 넣고 GPU로 전달. graph의 기록과 재생을 담당 |
| stream | launch 요청의 작업 큐. 넣은 순서대로 실행 |
| GPU | 큐에서 꺼낸 커널을 여러 스레드로 실행 |
| `torch.profiler` | CPU 쪽 연산과 GPU 커널의 이름, 횟수, 시간을 기록 |

## 흐름

eager 실행과 CUDA graph 재생에서 CPU가 GPU로 보내는 요청 횟수의 차이를 나타낸 흐름입니다.

```mermaid
sequenceDiagram
  participant PY as Python과 PyTorch
  participant RT as CUDA 런타임
  participant GPU as GPU
  Note over PY,GPU: eager 실행. 커널 N개면 launch N번
  loop 연산마다
    PY->>RT: dispatch 후 커널 launch
    RT-->>PY: 즉시 반환
    RT->>GPU: stream에서 순서대로 실행
  end
  PY->>RT: synchronize
  GPU-->>PY: 모든 커널 완료
  Note over PY,GPU: CUDA graph. 한 번 기록한 뒤 launch 1번
  PY->>RT: capture로 launch 순서 기록
  loop 재생마다
    PY->>RT: 입력 복사 후 replay 1번
    RT->>GPU: 기록된 커널 N개 실행
  end
```

## 실습

측정 절차와 채울 결과 표는 [2. 실습 설계](2-handson-plan.md)에, 환경 준비는 [setup.md](setup.md)에 있습니다.

## 부록. 실무에서 얻는 것

아래는 원리에서 나오는 판단 기준이며, 수치는 실습 후에 채웁니다.

- GPU 사용률이 낮은데 지연이 높으면 GPU 증설보다 CPU 단일 코어 사용률과 `--enforce-eager` 설정 여부를 먼저 확인합니다. launch 비용이 병목이면 CPU 클럭이 높은 인스턴스가 더 싼 해결책일 수 있습니다.
- CUDA graph의 효과는 배치가 커질수록 줄어듭니다. 대형 배치 처리량 위주의 워크로드에서 기동 시간이 문제라면 capture 크기를 줄이는 선택이 가능합니다.
- 비동기 실행 때문에 CUDA 오류의 stack trace는 실제 원인 줄과 다른 줄을 가리킬 수 있습니다. 재현할 때만 `CUDA_LAUNCH_BLOCKING=1`을 켭니다.
- TensorRT 같은 AOT 컴파일 엔진은 fusion을 빌드 시점에 끝내 두는 방식입니다. 실행은 빠르지만 모델, shape, GPU가 바뀌면 다시 빌드해야 합니다. 커리큘럼 W12에서 이어서 다룹니다.

## 참고 문서

1. [CUDA Programming Guide: Writing CUDA Kernels](https://docs.nvidia.com/cuda/cuda-programming-guide/02-basics/writing-cuda-kernels.html)
2. [CUDA Programming Guide: Asynchronous Execution](https://docs.nvidia.com/cuda/cuda-programming-guide/02-basics/asynchronous-execution.html)
3. [CUDA Programming Guide: CUDA Graphs](https://docs.nvidia.com/cuda/cuda-programming-guide/04-special-topics/cuda-graphs.html)
4. [CUDA Programming Guide: Lazy Loading](https://docs.nvidia.com/cuda/cuda-programming-guide/04-special-topics/lazy-loading.html)
5. [NVIDIA Technical Blog: Getting Started with CUDA Graphs](https://developer.nvidia.com/blog/cuda-graphs/)
6. [PyTorch: CUDA semantics (Asynchronous execution, CUDA Graphs)](https://docs.pytorch.org/docs/stable/notes/cuda.html)
7. [PyTorch: torch.compile](https://docs.pytorch.org/docs/stable/generated/torch.compile.html)
8. [PyTorch: torch.profiler](https://docs.pytorch.org/docs/stable/profiler.html)
9. [vLLM: torch.compile integration](https://docs.vllm.ai/en/latest/design/torch_compile.html)
10. [vLLM: Engine Arguments](https://docs.vllm.ai/en/latest/configuration/engine_args.html)
