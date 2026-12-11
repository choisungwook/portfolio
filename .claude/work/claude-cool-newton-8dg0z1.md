# taskq에 unhobbling-agent-harnesses 글의 권고 적용

- Branch: claude/cool-newton-8dg0z1

## 실행 계획

- [x] 1. task worker prompt에 한도(turn, 예산, 시작 시각)와 문제 보고 경로 추가
- [x] 2. bot prompt에 현재 시각, turn당 한도, 문제 보고 경로 추가
- [x] 3. orchestrator의 의무 위임 문구 완화
- [x] 4. 테스트, 버전 0.42.0, changelog, decision 기록
- [-] 5. 검증 의식·booster 제거 — 건너뜀: grep 결과 해당 문구 없음
- [-] 6. security_review 후속 task 제거 — 건너뜀: 완료 후 1회 검사라 글이 권하는 형태

## 다음 세션이 알아야 할 것

- orchestrator instructions는 seedAgents가 처음 한 번만 DB에 넣으므로 기존 설치본에는 반영되지 않음

## 추가 요청 (2차)

- [x] 7. 아키텍처 SVG (`wiki/architecture.svg`, architecture.md에서 링크)
- [x] 8. bot 삭제 후 설정 창이 남는 버그: `mutate()`가 204의 null을 실패로 반환
