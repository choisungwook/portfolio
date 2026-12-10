# 검증 사다리(구조→정적 분석→테스트→형식 기법→런타임→피드백 루프→판단)를 저장소에 적용

- Branch: claude/loving-maxwell-nuig68

## 실행 계획

- [x] 1. 피드백 루프: workspace별 `verify.json` + 실행기 `.github/scripts/verify.py` + manifest 검사
- [x] 2. 샌드박스: `verify.py`의 환경 격리, `.claude/settings.json` sandbox, 클라우드 SessionStart hook
- [x] 3. 정적 분석: ast-grep 규칙 2개와 규칙 테스트, workflow permissions 검사, 산문 규칙을 검사로 이전
- [x] 4. pilot(akbun-taskq): 속성/모델 기반 테스트, Z3 증명, 뮤테이션
- [-] 4a. taskq 상태 전이표와 타입 — 건너뜀: 전체 테스트에서 전이 30종이 관측됨(사용자의 수동 이동 포함). 표를 강제하려면 제품 규칙 결정이 먼저 필요
- [-] 4b. taskq 죽은 코드(knip), import 경계 검사 — 건너뜀: 시간. 다음 작업 후보
- [x] 5. 기존 verify-*.yml 13개가 verify.py를 부르도록 이전
- [x] 6. 규칙 문서(AGENTS.md, code-review.md, verify.md) 갱신, taskq knowledge 기록
- [ ] 7. PR 생성 전: 서브에이전트 리뷰, 이 파일 삭제 (PR은 사용자가 요청하면 만든다)

## 다음 세션이 알아야 할 것

- verify.json이 없는 product 26개는 `.github/scripts/checks/verify-baseline.json`에 있음
- `.claude/settings.json`의 sandbox는 클라우드에서 시험할 수 없었음. 로컬(macOS)에서 git push, npm ci, cargo가 sandbox 안에서 도는지 사용자 확인 필요
- actionlint는 로컬에서 못 돌림(docker 실행이 거부됨). PR의 CI가 처음 검사함
- taskq `startBotTask`는 UPDATE에 lock_key 조건이 없음. 의도인지 미확인. knowledge/decisions/2026-12-lock-proof-covers-runner-claim-only.md 참고
- taskq 뮤테이션 점수 59%(기준 55). `parseTaskPatch` 쪽 생존 변이가 많음
- `unused/` 삭제는 사용자 확인 전이라 하지 않음
- 클라우드에서 되는 설치 경로: npm registry, PyPI. github.com release 내려받기는 403
