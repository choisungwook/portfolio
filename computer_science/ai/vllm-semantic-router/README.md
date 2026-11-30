# (실습안함) vLLM Semantic Router: 프롬프트 내용으로 vLLM 모델을 고르는 LLM 라우팅 설계

이 핸즈온은 아직 실습하지 않은 설계 단계입니다. 실습 코드와 측정 결과는 없고, 문서 안의 기대 결과는 모두 가설입니다.

사용자는 `model: "auto"`로 요청하고, 게이트웨이가 프롬프트 내용을 보고 수학 문제는 큰 모델로, 잡담은 작은 모델로 보내는 구성이 목표입니다. 함께 쓰는 게이트웨이, 측정 도구, 워밍업은 각각 다른 핸즈온으로 나눴고 설계 문서에서 링크합니다.

- [kgateway 이론](../../../kubernetes/kgateway/)
- [vllm bench 동작 원리](../vllm-bench/)
- [vLLM 워밍업](../vllm-warmup/)

이 핸즈온이 측정하는 비용은 라우팅으로 늘어나는 지연 시간입니다. GPU 절감과 품질 손실은 측정 범위가 아니므로, 이 핸즈온만으로는 라우팅을 도입할 가치가 있는지 결론을 내릴 수 없습니다.

## 문서

| 번호 | 문서 | 내용 |
|---|---|---|
| 0 | [설계](docs/0-design.md) | 필요성 검토, 기능 지도, 시나리오 순서, 실행 환경, 미결정 사항 |
| 1 | [Semantic Router 설계](docs/1-semantic-router-vllm.md) | ext_proc 기반 모델 선택, signal과 decision, route cache, kgateway 연동 설계 |
