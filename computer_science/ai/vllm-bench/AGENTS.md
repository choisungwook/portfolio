# vllm-bench

`vllm bench serve`가 요청 도착 시각을 만들고 스트리밍 chunk 시각으로 TTFT·TPOT·ITL을 계산하는 원리와 기본 데이터셋, Mooncake trace 재생을 정리한 이론 핸즈온이다.

글로벌 규칙은 @../../../AGENTS.md 를 따른다.

## 상태

설계만 있고 구현은 없다. 옵션 의미와 데이터셋 목록은 vLLM 버전마다 바뀐다. 2026년 11월 공식 문서 기준이고 구현 시 `--help`로 다시 확인한다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
