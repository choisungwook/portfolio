# kgateway-semantic-router-vllm

kgateway의 구조, vLLM Semantic Router로 프롬프트 내용에 따라 vLLM 모델을 고르는 라우팅, `vllm bench`의 측정 원리를 한 흐름으로 묶은 핸즈온이다.

글로벌 규칙은 @../../../AGENTS.md 를 따른다.

## 상태

설계만 있고 구현은 없다. 구현을 시작하기 전에 [docs/0-design.md](docs/0-design.md)의 "미결정 사항"부터 정한다. 문서의 버전별 동작(kgateway v2.2, vLLM `--burstiness`, Semantic Router 헤더 이름)은 2026년 11월에 공식 문서로 확인한 것이라 구현 시점의 버전으로 다시 확인한다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
