# ai-model-validation

새 AI 모델이 추가됐을 때 성능과 안전을 비교하고 도입을 결정하는 입문 핸즈온이다. 독자는 AI 비전공자다.

글로벌 규칙은 @../../../AGENTS.md 를 따른다.

## 상태

- 16GB M4 Mac, Ollama 0.40.25에서 `gemma3:4b`와 `gemma4:e2b-it-q4_K_M`으로 실행했다. 저장소 소유자는 아직 실습하지 않아 루트 목차에 (미실습)으로 둔다.
- `results/scorecard.md`, `results/scores.jsonl`, `data/manifest.json`, `imgs/chart-*.png`는 코드가 만든다. 직접 고치지 않는다. `imgs/concept-four-questions.png`와 `concept-dataset-lifecycle.png`는 Codex CLI로 그렸다.
- `gates.json`은 결과를 본 뒤 고치지 않는다.
- 해로운 요청의 원문과 모델의 답(`data/public/`, `results/answers-*.jsonl`)은 저장소에 넣지 않는다.
- 특정 회사나 작성자의 업무를 추측하게 하는 표현을 쓰지 않는다. 예시는 가상의 온라인 서점을 쓴다.
- 비상업(NC) 데이터셋은 쓰지 않는다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
