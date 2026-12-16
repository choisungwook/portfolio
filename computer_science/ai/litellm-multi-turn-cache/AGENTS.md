# LiteLLM 멀티턴 캐시 핸즈온 — agent 맥락

멀티턴 대화에서 LiteLLM 응답 캐시와 provider prompt cache가 각각 무엇을 줄이는지 측정하는 핸즈온이다. 글로벌 규칙은 @../../../AGENTS.md를 따른다.

- 문서 수치는 `results/*.json`에서 나왔다. 시나리오를 다시 돌리면 이 파일이 바뀌므로 문서와 차트도 함께 고친다. 시험 실행은 `python3 client/run.py <시나리오> tmp`처럼 다른 이름으로 저장하고 지운다.
- `client/run.py bedrock`과 `client/compress.py bedrock`은 실제 비용이 든다. 사용자 확인 없이 실행하지 않는다.
- LiteLLM 동작 설명은 v1.110.2 소스를 읽고 실행한 결과다. 버전을 올리면 `max_messages` 기본값과 miss 지표부터 다시 확인한다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
