# Decisions

## 목록

* [LiteLLM에 붙일 Bedrock guardrail 기본 구성](2026-11-litellm-guardrail-defaults.md) - Bedrock guardrail 하나를 가리키는 LiteLLM guardrail 여섯 개. 입력은 pre_call + 마스킹, 출력은 buffered, PII는 방향별 action 명시.
* [실습은 콘솔, API, LiteLLM 순서로 같은 guardrail을 호출한다](2026-11-handson-path-order.md) - 문서는 스크립트 대신 호출 API를 명시하고 콘솔 테스트부터 시작.
