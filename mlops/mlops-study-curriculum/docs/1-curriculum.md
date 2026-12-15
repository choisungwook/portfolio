# MLOps 공부 커리큘럼: LLM 서빙과 GPU 클러스터 운영 26주

## 커리큘럼의 목표와 전제

이 커리큘럼은 Kubernetes와 클라우드 인프라를 운영해 온 DevOps 엔지니어가 ML/LLM 플랫폼을 공부하기 위한 26주 계획이다. 목표는 두 가지다. 하나는 금융권 ML 플랫폼 채용공고가 요구하는 역량을 핸즈온으로 채우는 것이고, 다른 하나는 그 도구들이 기대고 있는 기초 이론과 쉽게 변하지 않는 펀더멘털을 남에게 설명할 수 있을 만큼 이해하는 것이다.

두 번째 목표가 더 오래 남는다. vLLM의 설정 이름은 1~2년이면 바뀌지만, PagedAttention이 빌려 온 운영체제의 paging이나 continuous batching을 설명하는 큐잉 이론은 수십 년째 그대로다. 도구는 원리를 구현한 하나의 사례일 뿐이라서, 원리를 알면 새 도구가 나와도 "이건 무엇을 어떻게 바꾼 것인가"로 읽을 수 있다. 그래서 모든 주차에 그 주의 도구 밑에 있는 펀더멘털을 하나씩 붙였다.

공고는 MLflow, Airflow, Kubeflow 같은 ML 플랫폼 운영부터 Feature Store, LLM 서빙, LLMOps, Hybrid 인프라까지 넓게 걸쳐 있다. 주말 5시간으로 이 전부를 균등하게 다루면 1년이 넘게 걸리고, 그만큼 하나하나가 얕아진다. 그래서 기술적 깊이를 가장 많이 요구하고 펀더멘털과의 연결이 가장 촘촘한 두 영역인 **LLM 서빙 최적화**와 **GPU 클러스터 운영**을 핵심 26주로 삼고, 나머지는 확장 트랙으로 미뤘다.

ML 원리는 추론까지만 다룬다. 플랫폼 엔지니어가 서빙 설정을 판단하려면 attention이 무엇을 계산하고 KV cache가 왜 메모리를 차지하는지 알아야 한다. 반면 모델 학습 알고리즘 자체는 ML Modeler의 영역이라, 분산 학습은 GPU 스케줄링과 집합 통신 관점에서만 다룬다.

학습 시간은 주말 5시간 기준이고, 대략 펀더멘털에 2시간, 핸즈온과 측정에 3시간을 쓴다. 복습하고 소화하는 시간은 여기에 넣지 않았다. 한 주에 끝나지 않으면 다음 주로 넘겨도 되지만 순서는 지킨다. Phase 1의 추론 원리를 모르면 Phase 2에서 엔진을 비교할 근거가 없고, Phase 2에서 측정한 수치가 없으면 Phase 3의 오토스케일링 기준을 정할 수 없기 때문이다.

## 지금까지 학습한 범위와 비어 있는 범위

이 저장소에는 이미 ML 플랫폼의 상당 부분이 핸즈온으로 남아 있다. 새 커리큘럼은 이 기반 위에 쌓고, 이미 한 것은 다시 하지 않고 재사용한다.

| 구분 | 영역 | 저장소의 핸즈온 |
|---|---|---|
| 이미 실습함 | Kubeflow, MLflow, KServe, Feast, GPU time-slicing | [ML Platform Engineering Part 2](../../ml-platform-engineering-part2/), [Kubeflow](../../kubeflow/), [Feast 신용평가](../../feast-aws-credit-scoring-tutorial/) |
| 이미 실습함 | LLM Gateway, SSE 부하 테스트 | [LiteLLM](../../../computer_science/ai/litellm/), [Bifrost](../../../computer_science/ai/bifrost/), [LiteLLM SSE 부하 테스트](../../../computer_science/ai/litellm-sse-load-test/) |
| 이미 실습함 | EKS, Karpenter, Argo CD, Helm | [kubernetes/eks](../../../kubernetes/eks/), [kubernetes/argocd](../../../kubernetes/argocd/) |
| 이미 실습함 | 리눅스 namespace·cgroup, RED·USE method | [linux_namespace](../../../computer_science/linux_namespace/), [linux_cgroup](../../../computer_science/linux_cgroup/), [red_and_use_method](../../../computer_science/red_and_use_method/) |
| 이론만 있음 | vLLM 벤치마크, 워밍업, 라우팅 | [vllm-bench](../../../computer_science/ai/vllm-bench/), [vllm-warmup](../../../computer_science/ai/vllm-warmup/), [vllm-semantic-router](../../../computer_science/ai/vllm-semantic-router/) |
| 비어 있음 | SGLang, Triton, TensorRT-LLM, KEDA, Kueue, DCGM 지표 해석, Hybrid | 이 커리큘럼의 핵심 26주 |
| 비어 있음 | ScyllaDB, Airflow, JupyterHub 운영, Vector DB 운영, GKE | 확장 트랙 |

## 실습 환경 정책

기본 실습 환경은 Windows의 RTX 5060(WSL2)이고, 그 환경에서 안 되는 실습은 RunPod를 쓴다. 어느 환경으로 할지는 핸즈온을 시작하기 전에 매번 다시 정한다. 같은 실습이라도 그 주의 GPU 가용성, 비용, 모델 크기에 따라 맞는 환경이 달라지기 때문이다.

RTX 5060은 VRAM이 8GB라 1~4B 모델은 FP16 그대로 올라가지만, 8B 모델은 4bit 양자화가 필요하다. 추론 원리를 측정하는 데는 작은 모델로 충분하다. prefill과 decode의 비용 차이, KV cache 증가량, batching 효과는 모델 크기와 상관없이 같은 원리로 나타나기 때문이다. 다만 MIG와 멀티 GPU는 소비자용 GPU 한 장으로 재현할 수 없다.

RunPod를 클라우드 GPU로 고른 이유는 시간당 가격이 AWS보다 낮고, 공식 CLI(`runpodctl`)가 있어서 agent가 인스턴스를 띄우고 회수하는 과정을 자동화할 수 있기 때문이다. 대신 RunPod Pod는 가상 머신이 아니라 컨테이너라서 그 안에서 kind나 k3d를 띄울 수 없다. 그래서 RunPod는 서빙 엔진 벤치마크와 멀티 GPU 실습에만 쓰고, Kubernetes 실습은 WSL2 위의 kind에서 한다. GPU를 실제로 할당하지 않아도 되는 스케줄링 실습(Kueue, Karpenter)은 가짜 GPU 자원을 광고하는 fake-gpu-operator나 KWOK로 대신한다.

| 실습 유형 | 기본 환경 | 대안과 제약 |
|---|---|---|
| 컨테이너로 서빙 엔진 실행, 1~4B 모델 벤치마크 | RTX 5060 (WSL2 Docker) | 8B 이상이거나 엔진이 Blackwell 소비자 GPU를 지원하지 않으면 RunPod |
| kind에서 실제 GPU Pod 실행 | RTX 5060 (WSL2 kind) | WSL2는 GPU를 `/dev/dxg`로 노출해서 device plugin이 공식 지원되지 않는다. W2에서 동작 여부를 확인하고, 안 되면 가상 머신형 GPU를 따로 정한다 |
| GPU 스케줄링, 노드 오토스케일링 | kind + fake-gpu-operator 또는 KWOK | 실제 GPU가 필요 없다 |
| 멀티 GPU, MIG | RunPod (멀티 GPU) | MIG는 호스트 관리자 권한이 필요해서 RunPod에서도 설정할 수 없다. 이론과 3D 도면으로만 다룬다 |

클라우드 GPU 예산은 월 100달러이고, 멀티 GPU 실습은 필요한 주에만 몇 시간 쓴다.

## 주차별 학습 흐름

모든 주차는 같은 흐름을 따른다. 원리 질문 하나로 시작해서 그 밑의 펀더멘털을 공부하고, 3D 입체도면으로 구조를 보고, 가설을 세운 뒤 핸즈온으로 검증하고, 측정한 수치를 기록한다. 마지막으로 남에게 설명한다. 원리를 읽고 끝내면 아는 것 같은 착각만 남는다. 가설을 먼저 세우고 수치로 확인해야 무엇을 몰랐는지 드러나고, 남에게 설명하려고 해야 어디서 말이 막히는지 드러난다.

"남에게 설명하기"는 두 단계로 확인한다. 먼저 비전공 동료에게 5분 안에 비유와 3D 도면만으로 핵심을 전달하는 쉬운 설명을 쓴다. 그다음 면접관이 "왜?"를 세 번 물었을 때 원리로 답하는 꼬리질문 세 단계에 답한다. 둘 다 노트를 보지 않고 쓴다. 쉬운 설명은 핵심을 골라냈는지를, 꼬리질문은 그 핵심의 근거까지 내려갔는지를 확인한다.

주차마다 학습지 HTML이 한 장씩 있다. 학습지의 형식과 3D 표현 규칙은 [학습지 HTML 형식](2-worksheet-spec.md)에 있다. 아래 표의 "3D·애니메이션" 열에서 HW는 하드웨어 입체도면, SW는 소프트웨어 내부 입체도면, ▶는 동작 애니메이션이다.

## Phase 0. GPU가 Pod까지 가는 경로 (W1–2)

DevOps 엔지니어가 GPU 워크로드를 처음 운영할 때 가장 먼저 막히는 곳은 모델이 아니라 GPU가 컨테이너와 Pod에 보이는 경로다. 드라이버, 컨테이너 런타임, device plugin 중 어디가 끊겼는지 모르면 장애를 추적할 수 없다. 이 경로의 밑에는 "컨테이너는 격리된 프로세스이고, 하드웨어는 커널이 노출한 파일로 보인다"는 운영체제의 기본 원리가 있다.

| 주차 | 원리 질문 | 펀더멘털 | 3D·애니메이션 | 핸즈온과 측정 | 환경 |
|---|---|---|---|---|---|
| W1 | 컨테이너는 어떻게 호스트의 GPU를 보는가? | device file과 ioctl, mount namespace, 커널 공간과 유저 공간의 경계 | HW: GPU 서버 절단면(SM, VRAM, PCIe, 커널 드라이버, 디바이스 노드). ▶ `--gpus` 옵션이 디바이스 노드와 드라이버 라이브러리를 컨테이너에 마운트하는 과정 | WSL2 Docker와 RunPod에서 컨테이너 안의 디바이스 노드와 마운트된 라이브러리를 비교한다. NVIDIA Container Toolkit의 CDI spec을 읽는다 | RTX 5060, RunPod |
| W2 | kubelet은 GPU를 어떻게 스케줄링할 수 있는 자원으로 아는가? | 플러그인 인터페이스(Unix socket 위의 gRPC), 선언적 상태와 reconcile 루프 | SW: 노드 단면(kubelet, device plugin, extended resource). ▶ Register, ListAndWatch, Allocate 호출 순서 | kind에 NVIDIA device plugin을 설치하고, WSL2에서 실패하면 `/dev/dxg` 때문에 실패하는 지점을 로그로 찾는다. fake-gpu-operator로 가짜 GPU를 광고해 스케줄링만 따로 확인한다 | RTX 5060 (kind) |

## Phase 1. LLM 추론 원리 (W3–8)

서빙 설정값 대부분은 GPU 메모리와 메모리 대역폭을 어떻게 나눌지에 대한 결정이다. Phase 1은 이 결정의 근거를 컴퓨터 구조, 운영체제, 큐잉 이론, 수치 표현, 병렬 컴퓨팅이라는 고전 원리로 설명하고 작은 모델로 측정한다. 측정 도구는 `vllm bench serve`이고, 동작 원리는 [vllm bench 동작 원리](../../../computer_science/ai/vllm-bench/)에 정리되어 있다.

| 주차 | 원리 질문 | 펀더멘털 | 3D·애니메이션 | 핸즈온과 측정 | 환경 |
|---|---|---|---|---|---|
| W3 | decode 단계는 왜 GPU 연산 능력을 다 쓰지 못하는가? | attention의 Q·K·V 행렬 연산, 메모리 계층과 memory wall, roofline 모델 | HW: GPU 칩 내부(SM과 VRAM 사이의 대역폭). ▶ prefill(행렬×행렬)과 decode(행렬×벡터)에서 오가는 데이터량 비교, roofline 위의 작업점 이동 | prompt 길이를 바꿔 TTFT를, batch 크기를 바꿔 TPOT과 처리량을 측정한다. arithmetic intensity를 손으로 계산해 측정값과 맞춰 본다 | RTX 5060 |
| W4 | KV cache는 왜 그만큼 메모리를 차지하는가? | 가상 메모리와 paging, 페이지 테이블, 내부·외부 단편화 | HW: VRAM 단면(가중치, KV cache 블록, activation). ▶ PagedAttention 블록 테이블이 요청마다 블록을 할당하고 해제하는 과정 | KV cache 크기 공식(2 × layer 수 × KV head 수 × head 차원 × dtype 바이트 × 토큰 수)으로 계산한 값을 vLLM 기동 로그의 블록 수와 대조한다. `gpu-memory-utilization`과 `max-model-len`을 바꿔 동시 요청 한계를 측정한다 | RTX 5060 |
| W5 | continuous batching은 처리량과 지연을 어떻게 맞바꾸는가? | 큐잉 이론(Little's law, 사용률이 1에 가까워질 때 대기 시간이 폭증하는 곡선) | ▶ static batching과 continuous batching 타임라인, chunked prefill이 decode 사이에 끼어드는 모습 | `max-num-seqs`와 `max-num-batched-tokens`를 바꿔 가며 요청률별 처리량과 goodput(SLO를 만족한 처리량)을 측정하고, Little's law로 동시 요청 수를 예측해 맞춰 본다 | RTX 5060 |
| W6 | 양자화는 무엇을 줄이고 무엇을 잃는가? | 부동소수점 표현(IEEE 754의 부호·지수·가수), 정밀도와 범위의 trade-off, 양자화 오차 | SW: 가중치 텐서의 비트 단면(FP16, FP8, INT4). ▶ 커널 안에서 dequantize되는 과정 | 같은 모델의 FP16, FP8, AWQ 4bit를 메모리, 처리량, 간단한 정답률로 비교한다 | RTX 5060 |
| W7 | 같은 prompt를 매번 다시 계산하지 않을 수 있는가? | 캐시 적중률과 내용 기반 주소화(해시), CPU의 투기적 실행 | ▶ prefix caching의 블록 해시 공유, speculative decoding의 draft 토큰 검증 | 같은 system prompt를 공유하는 워크로드에서 prefix caching을 켜고 끈 TTFT를 비교한다. speculative decoding(n-gram)의 수락률과 속도 변화를 측정한다 | RTX 5060 |
| W8 | 모델이 GPU 한 장에 들어가지 않으면 어떻게 나누는가? | Amdahl의 법칙, 집합 통신(ring all-reduce의 통신량) | HW: 멀티 GPU 서버(NVLink와 PCIe). ▶ tensor parallel의 all-reduce, pipeline parallel의 micro-batch 흐름 | 2-GPU 인스턴스에서 TP=1과 TP=2의 처리량과 지연을 비교하고, NCCL 통신이 지연에 얼마나 더해지는지 본다 | RunPod (멀티 GPU) |

## Phase 2. 서빙 엔진 비교 (W9–13)

공고는 vLLM, SGLang, Triton, TensorRT-LLM을 모두 언급한다. 엔진마다 최적화한 지점이 다르지만, 그 지점은 모두 Phase 1의 원리 중 하나를 다르게 구현한 것이다. 그래서 사용법을 외우기보다 같은 워크로드에서 무엇이 다르게 나오는지 측정하고, 그 차이를 원리로 설명하는 것이 목표다. W11에서는 LLM이 아닌 금융 ML 모델을 다루는데, 금융 서비스에는 신용평가처럼 전통 ML 모델이 여전히 많고 공고의 Triton도 그 용도에 가깝기 때문이다.

| 주차 | 원리 질문 | 펀더멘털 | 3D·애니메이션 | 핸즈온과 측정 | 환경 |
|---|---|---|---|---|---|
| W9 | 요청 하나는 vLLM 안에서 어떤 경로를 지나는가? | 이벤트 루프와 비동기 I/O, 커널 launch 오버헤드 | SW: API server, engine core, scheduler, worker, model runner의 층 구조. ▶ 요청이 큐에서 스케줄링되어 토큰으로 나오는 흐름 | 기준 벤치마크를 만들고, CUDA graph를 켜고 끈 차이와 워밍업 전후의 첫 요청 지연을 측정한다. [vllm-warmup](../../../computer_science/ai/vllm-warmup/) 설계를 실습으로 옮긴다 | RTX 5060 |
| W10 | SGLang의 RadixAttention은 prefix caching과 무엇이 다른가? | trie와 radix tree 자료구조, LRU eviction | SW: radix tree로 공유되는 KV cache. ▶ 멀티턴 대화에서 가지가 늘어나고 정리되는 모습 | 공유 prefix가 많은 멀티턴 워크로드로 vLLM과 SGLang을 같은 조건에서 비교한다 | RTX 5060 또는 RunPod |
| W11 | 신용평가 같은 전통 ML 모델은 어떻게 서빙하는가? | batching의 대기 시간과 처리량 trade-off, 계산 그래프 표현(ONNX IR) | SW: Triton의 model repository, scheduler, backend. ▶ dynamic batching 큐에서 요청이 모이는 지연 | [Feast 신용평가](../../feast-aws-credit-scoring-tutorial/) 모델을 ONNX로 변환해 Triton에 올리고, `perf_analyzer`로 dynamic batching을 켜고 끈 처리량과 p99를 측정한다 | RTX 5060 |
| W12 | 컴파일된 엔진은 왜 빠르고, 무엇이 불편한가? | 컴파일러 최적화(operator fusion), AOT와 JIT 컴파일 | SW: 모델 그래프가 커널 퓨전을 거쳐 엔진 파일이 되는 과정 | TensorRT-LLM 엔진을 빌드하고 vLLM과 비교한다. 빌드 시간과 GPU 아키텍처 종속성을 운영 비용으로 기록한다 | RunPod 우선 |
| W13 | 워크로드가 주어지면 어떤 엔진을 고를 것인가? | 벤치마크 방법론(통제 변수, 반복 측정과 분산), 다기준 의사결정 | SW: 엔진 4개를 지표 축 위에 놓은 비교 도면 | W9~W12의 측정값을 하나의 비교표로 모으고, 워크로드 유형별 선택 기준을 decision으로 남긴다 | 없음 |

## Phase 3. GPU 클러스터 운영 (W14–20)

엔진 하나를 잘 띄우는 것과 여러 팀의 GPU 워크로드를 클러스터에서 안정적으로 돌리는 것은 다른 문제다. Phase 3은 공고의 "확장성, 가용성, 성능, 비용 효율"을 GPU 공유, 관측, 오토스케일링, 스케줄링, 비용, 장애의 순서로 다룬다. 앞의 것이 뒤의 근거가 되도록 순서를 정했다. 관측 지표가 있어야 오토스케일링 기준을 정할 수 있고, 오토스케일링을 해야 비용을 계산할 대상이 생긴다. 펀더멘털은 운영체제의 스케줄링, 제어 이론, 스케줄링 이론, 분산 시스템의 장애 모델이다.

| 주차 | 원리 질문 | 펀더멘털 | 3D·애니메이션 | 핸즈온과 측정 | 환경 |
|---|---|---|---|---|---|
| W14 | GPU 한 장을 여러 Pod가 나눠 쓰면 무엇이 격리되고 무엇이 격리되지 않는가? | 시분할과 공간 분할, context switch 비용, 성능 격리와 장애 격리 | HW: GPU 칩 분할(MIG slice는 메모리와 SM을 나눠 가짐, time-slicing은 시간을 나눔, MPS는 동시 실행). ▶ time-slicing의 context switch | time-slicing으로 Pod 두 개를 올리고 noisy neighbor가 지연에 주는 영향을 측정한다. MIG는 3D 도면과 문서로만 다룬다 | RTX 5060 |
| W15 | GPU Util 100%는 GPU가 정말 바쁘다는 뜻인가? | 사용률의 정의와 샘플링, USE method | HW: SM 배열에서 실제로 활성인 SM이 켜지는 모습. ▶ 같은 GPU Util에서 SM Active가 다른 두 워크로드 | DCGM 지표(GPU_UTIL, SM_ACTIVE, SM_OCCUPANCY, DRAM_ACTIVE)를 Prometheus와 Grafana로 수집하고 prefill 위주 부하와 decode 위주 부하를 비교한다 | 환경 확인 필요 (WSL2와 컨테이너에서 DCGM 프로파일링 지표 지원 여부) |
| W16 | 사용자가 느린 응답을 겪을 때 어느 층에서 시간이 걸렸는가? | 분산 추적의 인과 관계(span, context propagation), tail latency와 RED method | SW: 요청 trace가 gateway, 엔진, 스케줄러 층을 관통하는 단면 | LiteLLM과 vLLM 앞뒤에 OpenTelemetry trace를 연결하고, vLLM 지표(`num_requests_waiting`, KV cache 사용률)로 대시보드를 만든다 | RTX 5060 (kind) |
| W17 | CPU 기반 HPA는 왜 LLM 서빙에 맞지 않고, 새 replica는 왜 늦게 뜨는가? | 피드백 제어 루프(측정 지연, 진동, hysteresis) | ▶ 콜드 스타트 타임라인(노드 준비, 이미지 pull, 모델 다운로드, 가중치 로딩, CUDA graph 캡처) | KEDA로 대기 요청 수 기반 스케일링을 구성하고, 콜드 스타트를 단계별로 측정한 뒤 모델 캐시 볼륨의 효과를 확인한다 | RTX 5060 (kind) |
| W18 | 학습 Job과 서빙이 GPU를 두고 다투면 누가 이기는가? | fair share와 DRF(Dominant Resource Fairness), gang scheduling과 교착 회피 | SW: ClusterQueue와 LocalQueue의 quota. ▶ admission, borrowing, preemption, gang scheduling | kind와 fake-gpu-operator로 GPU 8장 클러스터를 가정하고, 팀별 quota와 빌려 쓰기, 우선순위 선점을 Kueue로 재현한다 | kind (가짜 GPU) |
| W19 | GPU 노드는 언제 늘리고 줄이며, 토큰 하나에 얼마가 드는가? | bin packing(NP-hard 문제와 휴리스틱), 단위 비용 모델 | SW: NodePool, NodeClaim, 인스턴스의 관계. ▶ consolidation으로 노드가 합쳐지는 과정 | kind와 KWOK로 Karpenter GPU NodePool을 재현하고([Karpenter v1.15](../../../kubernetes/eks/karpenter/v1_15_features/) 재사용), 시간당 가격과 측정 처리량으로 100만 토큰당 비용을 계산한다 | kind (KWOK) |
| W20 | GPU가 죽으면 스트리밍 중인 요청은 어떻게 되는가? | 장애 모델(fail-stop, gray failure), 재시도와 멱등성, graceful degradation | ▶ 노드 drain 중 SSE 스트림이 끊기는 시점과 preStop이 버는 시간 | 스트리밍 도중 replica를 죽여 실패율을 측정하고, preStop, PDB, 재시도로 실패율을 줄인다 | RTX 5060 (kind) |

## Phase 4. 통합 프로젝트: 금융 LLM·ML 서빙 플랫폼과 Hybrid 확장 (W21–26)

마지막 6주는 앞에서 만든 조각을 하나의 플랫폼으로 묶어 이력서에 쓸 프로젝트로 만든다. 주제는 금융 상담 챗봇(LLM)과 신용평가 모델(ML)을 한 플랫폼에서 서빙하는 것이다. 로컬 kind 클러스터를 On-Premise로 보고, 부하가 넘칠 때 RunPod의 클라우드 GPU로 넘기는 Hybrid 구조를 넣는다. 공고의 Hybrid 관련 세 항목을 직접 다루기 위해서다.

금융 도메인에서 Hybrid가 어려운 이유는 단순히 클러스터가 두 개라서가 아니다. 고객 데이터가 들어간 요청은 On-Premise 밖으로 나가면 안 되고, 클라우드로 넘겨도 되는 요청만 골라 보내야 한다. 그래서 gateway의 라우팅 정책이 이 프로젝트의 중심이 되고, 펀더멘털도 신뢰 경계, 로드밸런싱, 네트워크 지연, 부하 테스트 방법론으로 이어진다.

| 주차 | 원리 질문 | 펀더멘털 | 3D·애니메이션 | 핸즈온과 측정 | 환경 |
|---|---|---|---|---|---|
| W21 | 어떤 요청이 On-Premise에 남고 어떤 요청이 클라우드로 가야 하는가? | 데이터 분류와 신뢰 경계(trust boundary), 최소 권한 | SW: 전체 플랫폼 입체도면(허브 도면과 같음) | 아키텍처와 데이터 분류 기준을 정하고 decision으로 남긴다 | 없음 |
| W22 | gateway는 장애와 과부하에서 요청을 어떻게 나누는가? | 로드밸런싱 알고리즘(power of two choices), circuit breaker, token bucket rate limit | ▶ On-Premise 우선 라우팅, 과부하 시 cloud burst, 민감 요청 차단 | LiteLLM에 모델별 라우팅, fallback, 테넌트별 rate limit과 budget, 민감 데이터 요청의 클라우드 전송 차단을 구성한다 | RTX 5060 + RunPod |
| W23 | 두 환경 사이의 네트워크와 모델 배포는 어떻게 맞추는가? | 지연과 대역폭(BDP), 터널 캡슐화와 MTU | HW: 두 사이트를 잇는 터널과 경로 | 터널로 두 환경을 연결하고 지연을 측정한다. MLflow registry의 같은 모델 버전이 양쪽에 배포되는지 확인한다 | RTX 5060 + RunPod |
| W24 | 모델 버전을 바꿀 때 사용자에게 영향을 주지 않으려면? | 선언적 수렴(GitOps reconcile), canary 판정의 통계적 근거 | ▶ canary로 트래픽 비율이 옮겨 가는 과정 | Argo CD ApplicationSet과 Helm으로 플랫폼을 배포하고 모델 버전을 canary로 교체한다 | RTX 5060 (kind) |
| W25 | 플랫폼은 어디까지 버티고 어디서 무너지는가? | 부하 모델(open loop와 closed loop), coordinated omission | ▶ 부하 증가에 따라 대기열, KV cache, burst가 차례로 반응하는 모습 | [SSE 부하 테스트](../../../computer_science/ai/litellm-sse-load-test/)의 k6 스크립트로 부하를 올리고, On-Premise GPU 장애를 주입해 failover를 확인한다. p99 TTFT, 실패율, 비용을 측정한다 | RTX 5060 + RunPod |
| W26 | 이 프로젝트를 문제, 구조, 수치로 설명할 수 있는가? | 26주의 펀더멘털을 하나의 지도로 다시 엮기 | 허브 도면에 측정값과 펀더멘털을 덧입힘 | 이력서 프로젝트 기술서(발견한 문제, 해결 구조, 수치 결과)와 예상 면접 질문을 정리한다 | 없음 |

## 확장 트랙 (W27 이후)

핵심 26주가 끝나면 공고의 나머지 영역을 아래 순서로 다룬다. 순서는 핵심 26주에서 만든 플랫폼에 얼마나 자연스럽게 붙는지를 기준으로 정했다. 확장 트랙도 같은 주차 흐름과 "남에게 설명하기"를 따른다.

| 트랙 | 기간 | 펀더멘털 | 핸즈온 |
|---|---|---|---|
| E1. Feature Store와 ScyllaDB | 4주 | CAP과 PACELC, quorum과 consistency level, consistent hashing ring, LSM tree와 compaction, shard-per-core | Feast의 online store를 ScyllaDB로 바꾸고 p99 조회 지연과 노드 장애 시 동작을 측정한다 |
| E2. ML 플랫폼 운영 | 4주 | DAG 스케줄링, 멀티테넌시 격리 | Airflow KubernetesExecutor, JupyterHub KubeSpawner와 GPU 프로필, MLflow의 DB와 artifact store 운영을 [Part 2](../../ml-platform-engineering-part2/)의 플랫폼에 더한다 |
| E3. LLMOps 플랫폼 | 4주 | 벡터 거리와 근사 최근접 탐색(HNSW 그래프), recall과 지연의 trade-off | Vector DB, RAG 파이프라인, LLM workflow를 플랫폼 서비스로 운영한다 |
| E4. 관리형 Kubernetes의 GPU | 3주 | 관리형 서비스의 책임 경계 | EKS의 실제 Karpenter GPU NodePool, GKE의 GPU time-sharing과 node auto-provisioning을 짧게 띄워 kind에서 재현한 것과 비교한다 |

## 공고 항목과 주차 매핑

| 공고 항목 | 주차 |
|---|---|
| Triton, vLLM, SGLang 기반 서빙 개발과 최적화 | W3–W13 |
| TensorRT-LLM 등 서빙 프레임워크 | W12, W13 |
| GPU 학습/서빙 워크로드의 확장성, 가용성, 성능, 비용 효율 | W14–W20 |
| 클러스터 운영, 오토스케일링, 모니터링 | W15–W19 |
| Prometheus, Grafana, OpenTelemetry | W15, W16 |
| EKS, GKE 기반 ML/LLM 워크로드 운영 | W19, E4 |
| On-Premise와 Cloud의 Hybrid 인프라 | W21–W25 |
| LLM Gateway | W16, W22 |
| Terraform, Helm, Argo CD 배포 자동화 | W24 |
| Feature Store, ScyllaDB, Cassandra | E1 |
| MLflow, Airflow, JupyterHub, Kubeflow | E2 (일부는 기존 핸즈온) |
| Workflow, Vector Database | E3 |
| 처리량, 지연, 비용, 장애율을 수치로 표현한 이력서 | W26 |
