# (실습안함) kgateway 이론: Gateway API를 Envoy 설정으로 번역하는 컨트롤 플레인

이 핸즈온은 아직 실습하지 않은 이론 정리입니다. 실습 코드와 측정 결과는 없습니다.

kgateway controller가 `Gateway`와 `HTTPRoute`를 Envoy 설정으로 바꿔 xDS로 내려주는 흐름, Gateway API를 쓰는 다른 구현과의 차이, v2.2에서 AI 기능이 agentgateway로 분리된 배경을 다룹니다. LLM 라우팅에 kgateway를 쓰는 설계는 [vLLM Semantic Router](../../computer_science/ai/vllm-semantic-router/) 핸즈온에 있습니다.

## 문서

| 번호 | 문서 | 내용 |
|---|---|---|
| 1 | [kgateway 이론](docs/1-kgateway.md) | Gateway API, 컨트롤 플레인과 Envoy, agentgateway 분리, 대안 비교 |
