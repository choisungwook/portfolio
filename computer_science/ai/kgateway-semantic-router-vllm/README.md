# (실습안함) kgateway와 vLLM Semantic Router로 만드는 LLM 라우팅, 그리고 vllm bench로 재는 지연 시간 비용

이 핸즈온은 아직 실습하지 않은 설계 단계입니다. 실습 코드와 측정 결과는 없고, 공식 문서를 읽고 정리한 이론과 설계만 있습니다. 문서 안의 기대 결과는 모두 가설입니다.

사용자는 `model: "auto"`로 요청하고, 게이트웨이가 프롬프트 내용을 보고 수학 문제는 큰 모델로, 잡담은 작은 모델로 보내는 구성이 최종 목표입니다. 이 구성을 만들려면 Kubernetes에서 트래픽을 받는 게이트웨이(kgateway), 프롬프트를 분류해 모델을 고르는 라우터(vLLM Semantic Router), 라우팅이 지연 시간을 얼마나 늘리는지 재는 도구(`vllm bench serve`)가 필요합니다. 새 vLLM Pod가 트래픽을 받기 전에 첫 실행 비용을 끝내 두는 워밍업도 같은 지연 시간 문제라서 함께 다룹니다.

제목의 "비용"은 라우팅을 넣어서 늘어나는 지연 시간을 뜻합니다. 작은 모델로 요청을 돌려 아끼는 GPU 비용과 큰 모델을 쓰지 않아 생기는 품질 손실은 이 핸즈온의 측정 범위가 아니므로, 이 핸즈온만으로는 라우팅을 도입할 가치가 있는지 결론을 내릴 수 없습니다.

## 문서

| 번호 | 문서 | 내용 |
|---|---|---|
| 0 | [설계](docs/0-design.md) | 필요성 검토, 기능 지도, 시나리오 순서, 실행 환경, 미결정 사항 |
| 1 | [kgateway 이론](docs/1-kgateway.md) | Gateway API, 컨트롤 플레인과 Envoy, agentgateway 분리 |
| 2 | [vLLM Semantic Router 설계](docs/2-semantic-router-vllm.md) | ext_proc 기반 모델 선택, signal과 decision, kgateway 연동 설계 |
| 3 | [vllm bench 동작 원리](docs/3-vllm-benchmark.md) | 요청 도착 시각 생성, 기본 데이터셋과 Mooncake trace 재생, TTFT·TPOT·ITL 계산, 측정값을 해석할 때 주의할 점 |
| 4 | [vLLM 워밍업](docs/4-vllm-warmup.md) | 엔진 내부 워밍업과 애플리케이션 워밍업, readiness 설계, 효과를 재는 테스트 설계 |
