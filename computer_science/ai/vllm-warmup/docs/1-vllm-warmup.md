# 1. vLLM 워밍업: 첫 요청이 느린 이유와 트래픽을 받기 전에 비용을 치르는 방법

vLLM 워밍업은 사용자 트래픽을 받기 전에 첫 실행에서만 생기는 비용을 미리 끝내 두는 작업입니다. vLLM은 서버를 열기 전에 엔진 안에서 메모리 프로파일링, `torch.compile`, CUDA graph capture를 스스로 실행합니다. 그래도 그 뒤에 남는 첫 실행 비용이 있고, 게이트웨이와 Semantic Router 같은 앞단 컴포넌트에도 따로 첫 요청 비용이 있습니다. 이 문서는 두 층의 워밍업을 나누고, Kubernetes에서 워밍업이 끝난 Pod만 트래픽을 받게 하는 설계와 그 효과를 재는 방법을 정리합니다. 아직 실습하지 않은 설계이며, 버전별 동작은 2026년 11월 기준이라 구현 시 확인합니다.

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 트래픽을 받기 전에 첫 실행 비용을 끝내고, 끝난 Pod만 Ready로 표시 |
| 쓰는 도구 | vLLM, Kubernetes `startupProbe`·`readinessProbe`, 워밍업 스크립트, `vllm bench serve` |
| 입력 | Pod 재시작 직후 요청, compile cache 유무, `--enforce-eager` 유무 |
| 작업 | [vLLM Semantic Router 설계](../../vllm-semantic-router/docs/0-design.md)의 시나리오 5 |
| 달성할 것 | 워밍업 유무에 따른 첫 요청 TTFT와 기동 시간 차이를 같은 조건에서 비교하고, 어느 단계가 시간을 쓰는지 로그로 설명 |

## 워밍업이 다루는 것과 다루지 않는 것

JVM 서비스를 운영해 봤다면 익숙한 문제입니다. JVM은 JIT 컴파일이 끝나기 전 첫 요청들이 느리므로, 배포 직후 더미 요청을 보내고 나서 로드밸런서에 붙입니다. vLLM도 GPU 커널을 처음 실행할 때 컴파일과 그래프 기록 비용이 들어서 같은 구조의 문제가 생깁니다.

워밍업은 두 층으로 나눕니다.

| 층 | 누가 실행 | 무엇을 하나 | 끝나는 시점 |
|---|---|---|---|
| 엔진 내부 워밍업 | vLLM이 기동 중에 자동 실행 | 메모리 프로파일링 실행, `torch.compile`, CUDA graph capture | HTTP 서버가 열리고 `/health`가 200을 반환하기 전 |
| 애플리케이션 워밍업 | 운영자가 만든 스크립트 | 사용자 요청과 같은 경로로 더미 요청을 보내 남은 첫 실행 비용을 소비 | 스크립트가 Ready를 표시할 때 |

워밍업이 다루지 않는 것도 있습니다. 모델 가중치를 내려받고 GPU로 올리는 시간은 워밍업이 아니라 모델 로딩 문제이고, 이미지 크기, 가중치 캐시, 스토리지 속도로 줄입니다. 워밍업은 로딩이 끝난 뒤의 "첫 실행" 비용만 대상으로 합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| cold start | Pod 생성부터 첫 토큰 응답까지 걸리는 전체 시간 | scale-out 직후 첫 요청 |
| memory profiling run | 최대 배치 크기의 더미 forward를 실행해 최대 activation 메모리를 측정하고 KV cache 크기를 정하는 단계 | 기동 로그의 KV cache 블록 수 |
| `torch.compile` | PyTorch 모델을 최적화된 커널로 컴파일. vLLM은 결과를 디스크에 캐시함 | `~/.cache/vllm/torch_compile_cache` |
| CUDA graph capture | GPU 커널 실행 순서를 그래프로 기록해 두고 재생하는 기능. 배치 크기마다 따로 기록함 | 기동 로그의 capture 진행 표시 |
| `--enforce-eager` | CUDA graph를 쓰지 않는 vLLM 옵션 | 기동 시간과 ITL 비교군 |
| 애플리케이션 워밍업 | 서버가 열린 뒤 더미 요청으로 남은 첫 실행 비용을 소비하는 작업 | `warmup.sh`가 요청 N건 전송 |

## 워밍업이 필요한 이유

vLLM이 `/health`에 200을 반환한 시점에는 엔진 내부 워밍업이 끝났습니다. 그런데 Kubernetes가 그 시점에 바로 트래픽을 보내면 다음 비용이 첫 사용자 요청에 더해질 수 있습니다.

- CUDA graph는 정해진 배치 크기에서만 기록합니다. 기록 범위를 넘는 배치 크기의 요청은 graph 없이 실행되고, 처음 보는 shape에서는 커널 JIT이나 autotuning이 일어날 수 있습니다(커널 종류와 버전마다 다르므로 확인 필요).
- prefix cache가 비어 있어 공통 system prompt를 쓰는 요청도 첫 요청은 prefill을 모두 계산합니다.
- tokenizer와 chat template 첫 호출, 게이트웨이의 upstream 연결 수립, Semantic Router 분류 모델의 첫 추론처럼 vLLM 밖의 첫 실행 비용도 같은 요청에 겹칩니다.

이 비용이 문제가 되는 순간은 scale-out과 롤링 배포입니다. 부하가 몰려 Pod를 늘렸는데 새 Pod의 첫 요청들이 느리면, 부하를 줄이려고 띄운 Pod가 TTFT p99를 오히려 올립니다. 반대로 워밍업을 길게 잡으면 Pod가 Ready가 되기까지 시간이 늘어 scale-out 반응이 늦어집니다. 워밍업 설계는 첫 요청 지연과 Ready 지연 중 무엇을 줄일지 고르는 일입니다.

다만 이 문제가 커지는 조건은 Pod가 자주 새로 뜨는 환경, 즉 autoscaling이 켜져 있거나 배포가 잦은 환경입니다. replica가 고정이고 배포가 드물다면 첫 요청 몇 건이 느린 비용은 배포 1번에 한 번뿐이라, 워밍업 스크립트와 entrypoint를 관리하는 비용이 더 클 수 있습니다. 이 핸즈온의 기본 실행 환경(GPU 1장, 단일 노드, autoscaling 없음)도 이 조건에 가깝습니다. 그래서 이 문서는 워밍업이 꼭 필요하다는 주장이 아니라, 필요해졌을 때 어떤 구조로 만들고 무엇으로 효과를 판단할지 정리하는 데 목적이 있습니다. 첫 실행 비용이 몇 초인지, 몇 건의 요청에 걸치는지는 모델과 GPU에 따라 달라서 시나리오 5의 측정 전에는 알 수 없습니다.

## 대안 비교

| 방식 | 얻는 것 | 포기하는 것 |
|---|---|---|
| 워밍업 없이 `/health`로 Ready | 설정이 단순하고 Ready가 가장 빠름 | 첫 사용자 요청이 남은 첫 실행 비용을 부담 |
| `readinessProbe`가 매번 추론 요청 | 추론 경로가 동작하는지 계속 확인 | probe 주기마다 GPU를 씀. 부하가 높을 때 probe가 timeout으로 실패해 Pod가 빠질 수 있음 |
| 워밍업 스크립트 + 완료 표시 파일 | 워밍업은 한 번만, readiness는 가벼운 파일 확인 | 스크립트와 entrypoint를 관리해야 함. 감싸는 스크립트가 종료 시그널 전달과 vLLM 프로세스 종료 감지를 직접 책임짐 |
| `postStart` hook에서 워밍업 | 별도 스크립트 진입점 불필요 | hook이 끝날 때까지 컨테이너가 Running이 되지 않고, hook 실패 시 컨테이너가 재시작됨. 실패 원인을 보기 어려움 |
| compile cache 영속화 | 재기동 시 `torch.compile` 시간을 줄임 | 볼륨 관리 필요. vLLM, PyTorch, GPU 종류가 바뀌면 캐시를 다시 만듦 |
| `--enforce-eager` | CUDA graph capture를 건너뛰어 기동이 빠름 | decode 단계에서 커널 실행 오버헤드가 늘어 ITL이 커질 수 있음 |

이 핸즈온의 기본안은 "워밍업 스크립트 + 완료 표시 파일"과 "compile cache 영속화"의 조합입니다. 워밍업은 Pod당 한 번이면 되고, readiness 판단은 GPU를 쓰지 않아야 부하가 높을 때도 Pod가 잘못 빠지지 않기 때문입니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| vLLM 엔진 | 기동 중 메모리 프로파일링, `torch.compile`, CUDA graph capture 실행 |
| `startupProbe` | `/health`를 확인. 모델 로딩과 엔진 내부 워밍업이 끝날 때까지 기다리는 긴 허용 시간 담당 |
| 워밍업 스크립트 | `/health` 200 확인 후 여러 길이의 프롬프트로 요청을 보내고 완료 표시 파일 생성 |
| `readinessProbe` | 완료 표시 파일 존재와 `/health`를 확인. GPU를 쓰지 않음 |
| compile cache 볼륨 | `~/.cache/vllm`을 노드 또는 PVC에 유지 |

## 흐름

Pod 생성부터 Service endpoint에 등록되기까지의 순서입니다. 엔진 내부 워밍업과 애플리케이션 워밍업이 어디서 나뉘는지 표시했습니다.

```mermaid
sequenceDiagram
  participant K as kubelet
  participant V as vLLM 컨테이너
  participant W as 워밍업 스크립트
  participant S as Service endpoint
  K->>V: 컨테이너 시작
  Note over V: 가중치 로딩
  Note over V: 엔진 내부 워밍업 (프로파일링, torch.compile, CUDA graph)
  K->>V: startupProbe GET /health
  V-->>K: 200
  W->>V: 더미 요청 N건 (여러 프롬프트 길이, 스트리밍)
  V-->>W: 응답
  W->>W: 완료 표시 파일 생성
  K->>V: readinessProbe (완료 파일과 /health 확인)
  K->>S: Ready, endpoint 등록
```

## 구현 설계

구현 세션에서 아래 순서로 만듭니다. 명령과 출력은 구현 후 채웁니다.

1. vLLM 컨테이너의 entrypoint를 감싸는 스크립트를 만듭니다. vLLM을 백그라운드로 띄우고, `/health`가 200이 될 때까지 기다린 뒤 워밍업 요청을 보냅니다. 이때 스크립트가 PID 1이 되므로 두 가지를 직접 처리해야 합니다. 하나는 SIGTERM을 vLLM에 전달하는 일이고, 전달하지 않으면 롤링 배포 때 진행 중인 요청을 정리하지 못하고 `terminationGracePeriodSeconds` 뒤에 강제 종료됩니다. 다른 하나는 vLLM 프로세스가 죽으면 스크립트도 종료하는 일이고, 그러지 않으면 컨테이너가 살아 있는 채로 남습니다. `readinessProbe`가 `/health`도 확인하므로 트래픽은 빠지지만, liveness 판단과 재시작은 따로 설계해야 합니다.
2. 워밍업 요청은 사용자 트래픽의 모양을 따라야 효과가 있습니다. 짧은 프롬프트와 긴 프롬프트, 동시 요청 몇 건을 섞어 CUDA graph 범위 밖의 배치 크기와 긴 prefill shape를 한 번씩 실행합니다. 공통 system prompt가 있으면 그것을 넣어 prefix cache를 채웁니다.
3. 워밍업이 끝나면 `/tmp/warmup-done` 같은 파일을 만들고, `readinessProbe`는 이 파일과 `/health`를 함께 확인합니다. probe에는 handler를 하나만 둘 수 있으므로 `exec` probe 하나에서 `test -f`와 `/health` 호출을 함께 실행합니다. 워밍업 요청이 실패하면 파일을 만들지 않아 Pod가 Ready가 되지 않게 합니다. 완료 파일은 컨테이너 파일시스템에 두고 `emptyDir` 볼륨에 두지 않습니다. `emptyDir`은 컨테이너가 재시작돼도 Pod가 살아 있는 동안 유지되므로, 재시작한 vLLM이 워밍업 없이 Ready가 될 수 있습니다.
4. `startupProbe`의 `failureThreshold × periodSeconds`는 compile cache가 없는 첫 기동 시간보다 길게 잡습니다. 짧으면 kubelet이 엔진 내부 워밍업 중인 컨테이너를 재시작하고, 재시작이 반복되면서 Pod가 CrashLoopBackOff에 빠져 Ready가 되지 않습니다.
5. `~/.cache/vllm`을 볼륨으로 마운트해 두 번째 기동부터 compile cache를 다시 씁니다.

게이트웨이 경유 구성에서는 워밍업 요청을 vLLM에 직접 보낼지 게이트웨이를 거쳐 보낼지 정해야 합니다. 직접 보내면 vLLM만 데워지고 Semantic Router 분류 모델의 첫 추론 비용은 남습니다. 라우터 Pod도 같은 방식으로 자기 워밍업을 갖는 설계를 기본안으로 둡니다.

## 테스트 설계

워밍업의 효과는 "첫 요청이 빨라졌다"는 인상이 아니라 같은 조건에서 반복한 수치로 남깁니다. 실행마다 Pod를 새로 만들어 GPU 메모리와 prefix cache 상태를 같게 맞춥니다. compile cache는 볼륨에 남으므로 Pod를 새로 만들어도 초기화되지 않습니다. 실험 3 외의 실험에서는 cache 볼륨을 모두 채운 상태나 모두 비운 상태 중 하나로 고정하고 그 상태를 결과와 함께 적습니다. 첫 요청 TTFT는 Pod 1개당 값 1개만 나오므로, Pod 생성을 여러 번 반복해 분포로 비교합니다.

| 번호 | 실험 | 바꾸는 조건 | 측정값 |
|---|---|---|---|
| 1 | 기동 단계별 시간 | 없음 | vLLM 기동 로그의 모델 로딩, `torch.compile`, CUDA graph capture 소요 시간 |
| 2 | 첫 요청 지연 | 애플리케이션 워밍업 유무 | Ready 직후 요청 1건의 TTFT와, 이어서 보낸 요청 20건의 TTFT 중앙값. 워밍업이 prefix cache를 채우는 경우 같은 system prompt를 쓰는지 함께 기록 |
| 3 | compile cache 효과 | cache 볼륨 비움 대 유지 | Pod 생성부터 Ready까지 시간, 기동 로그의 compile 시간 |
| 4 | eager 모드 trade-off | `--enforce-eager` 유무 | 기동 시간, 같은 부하에서 ITL과 TPOT |
| 5 | scale-out 중 지연 | 워밍업 유무, 부하 중 replica 1→2 | scale-out 전후 TTFT p99 시계열. GPU 여유가 있는 환경에서만 진행 |

실험 2는 첫 요청 TTFT와 이후 요청 TTFT의 차이가 워밍업 유무에 따라 줄어드는지가 판단 기준입니다. 첫 요청이 빨라도 Ready까지의 시간이 크게 늘었다면 두 값을 함께 적어야 판단할 수 있습니다. 실험 5는 [vllm bench 동작 원리](../../vllm-bench/docs/1-vllm-bench.md)의 부하를 그대로 쓰고, scale-out 시각을 기록해 TTFT 그래프와 대조합니다. 기본 실행 환경은 GPU 1장에 vLLM 2개를 0.4씩 올리므로 replica를 하나 더 띄울 GPU 메모리가 없습니다. 실험 5는 GPU 2장 인스턴스를 쓰거나, 모델 하나만 띄우고 그 모델의 replica를 늘리는 별도 구성에서 진행합니다.

`vllm bench serve`에도 `--num-warmups` 옵션이 있습니다(v0.14.1 문서 기준 기본값 0, 어느 버전부터 있었는지는 확인 필요). 벤치마크 시작 전에 요청을 먼저 보내는 옵션이며, 이 요청이 결과 지표에서 빠지는지는 문서에 명시되어 있지 않아 확인 필요입니다. 실험 2에서는 bench 워밍업이 서버 워밍업 효과를 가리므로 `--num-warmups 0`으로 두고, 다른 시나리오의 정상 상태 측정에서는 워밍업 요청을 넣어 첫 실행 비용을 측정에서 뺍니다.

## 부록. 설계 단계에서 정리한 판단

- `/health` 200은 "서버가 열렸다"는 신호이지 "첫 요청이 빠르다"는 신호가 아닙니다. readiness 조건을 무엇으로 둘지가 워밍업 설계의 시작입니다.
- 워밍업 요청의 모양이 사용자 트래픽과 다르면 워밍업을 했는데도 첫 사용자 요청이 느립니다. 짧은 프롬프트 1건만 보내는 워밍업은 긴 prefill shape를 데우지 못합니다.
- compile cache는 vLLM 버전, PyTorch 버전, GPU 종류, 모델 설정이 같아야 재사용됩니다. 노드 종류가 섞인 클러스터에서는 cache hit을 기대하지 말고 기동 시간을 cache miss 기준으로 잡습니다.
- 워밍업 시간은 scale-out 반응 시간에 그대로 더해집니다. autoscaler의 판단 주기와 합쳐 부하가 몰린 뒤 몇 초 만에 새 Pod가 트래픽을 받는지 계산해 두어야 HPA 기준값을 정할 수 있습니다.

## 참고 문서

1. [vllm bench serve CLI (v0.14.1, `--num-warmups`)](https://docs.vllm.ai/en/v0.14.1/cli/bench/serve/)
2. [Amazon EKS: fast model loading for ML inference](https://docs.aws.amazon.com/eks/latest/userguide/ml-inference-fast-model-loading.html)
3. [Cut GPU cold starts (The New Stack)](https://thenewstack.io/cut-gpu-cold-starts/)
4. [Foundry: Template-Based CUDA Graph Context Materialization for Fast LLM Serving Cold Start (arXiv 2604.06664)](https://arxiv.org/pdf/2604.06664)
5. [Kubernetes: liveness, readiness and startup probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)
