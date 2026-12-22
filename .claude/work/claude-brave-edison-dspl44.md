# EPP(Endpoint Picker)가 LLM 서빙에 필요한 이유 핸즈온

- Branch: claude/brave-edison-dspl44
- Workspace: kubernetes/inference-extension-epp

## 실행 계획

- [x] 1. 외부 의존성 없는 3D 시뮬레이션 `viz/index.html` 작성 (RR / Least Request / EPP, 한 건 보내기 + 연속 유입)
- [x] 2. Playwright로 시뮬레이션 실행, 정책별 수치 추출(`scripts/measure.mjs`)과 스크린샷
- [x] 3. docs 작성: setup, 1-why-epp, 2-simulation, 3-gateway-api
- [x] 4. README(허브), AGENTS.md, 루트 README 목차, knowledge decision
- [x] 5. mermaid 렌더링 검사

## 다음 세션이 알아야 할 것

- 실제 클러스터 실습은 범위 밖이다. 수치는 브라우저 시뮬레이션 모델의 결과이고 vLLM 실측이 아니다.
- GAIE와 llm-d 사실관계는 웹 조사 결과로 확인한 것만 문서에 쓴다.
