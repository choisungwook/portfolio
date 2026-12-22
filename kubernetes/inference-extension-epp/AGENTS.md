# inference-extension-epp

LLM 서빙에서 EPP(Endpoint Picker)가 필요한 이유를 브라우저 시뮬레이션으로 확인하고, Gateway API Inference Extension으로 연결하는 방법을 정리한 핸즈온이다.

글로벌 규칙은 @../../AGENTS.md 를 따른다.

## 상태

시뮬레이션과 문서만 있고 실제 클러스터 실습은 없다. 문서의 수치는 `scripts/measure.mjs`의 출력이다. `viz/index.html`의 `SIM-BEGIN`과 `SIM-END` 사이 모델을 고치면 측정을 다시 실행하고 문서 1과 2의 표와 `imgs/`를 함께 갱신한다. API 버전과 EPP 설정 이름은 2026년 12월 기준이다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.
