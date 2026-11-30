# vllm-semantic-router

kgateway Envoy 앞단에 vLLM Semantic Router를 ext_proc로 붙여 프롬프트 내용에 따라 vLLM 모델을 고르는 라우팅 설계 핸즈온이다.

글로벌 규칙은 @../../../AGENTS.md 를 따른다.

## 상태

설계만 있고 구현은 없다. 구현을 시작하기 전에 [docs/0-design.md](docs/0-design.md)의 "미결정 사항"부터 정한다. Semantic Router 헤더 이름과 설정 키, kgateway ext_proc 필드는 2026년 11월 공식 문서 기준이다. 구현 시점의 버전으로 다시 확인한다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
