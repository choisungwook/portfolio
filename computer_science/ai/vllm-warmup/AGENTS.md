# vllm-warmup

vLLM 첫 요청이 느린 이유와, 엔진 내부 워밍업 뒤에 남는 첫 실행 비용을 트래픽 전에 끝내는 readiness 설계와 테스트 설계를 정리한 핸즈온이다.

글로벌 규칙은 @../../../AGENTS.md 를 따른다.

## 상태

설계만 있고 구현은 없다. vLLM 기동 단계와 `--num-warmups` 동작은 2026년 11월 공식 문서 기준이다. 구현 시점의 버전으로 다시 확인한다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
