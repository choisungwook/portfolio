# 검증 사다리(구조→정적 분석→테스트→형식 기법→런타임→피드백 루프→판단)를 저장소에 적용

- Branch: claude/loving-maxwell-nuig68

## 실행 계획

- [ ] 1. 피드백 루프: workspace별 `verify.json` + 실행기 `.github/scripts/verify.py` + manifest 검사
- [ ] 2. 샌드박스: 도구 버전 고정 파일, bootstrap 스크립트, `.claude/settings.json` sandbox, 클라우드 SessionStart hook
- [ ] 3. 정적 분석: ast-grep 규칙(사용자 정의 lint + codemod), workflow permissions 검사, 산문 규칙을 검사로 이전
- [ ] 4. pilot(akbun-taskq): 상태 전이 타입, 속성/모델 기반 테스트, Z3 증명, 뮤테이션, 죽은 코드, import 규칙
- [ ] 5. 기존 verify-*.yml이 verify.py를 부르도록 이전
- [ ] 6. 규칙 문서(AGENTS.md, code-review.md) 갱신, knowledge 기록

## 다음 세션이 알아야 할 것

- 클라우드 컨테이너: node 22, cargo 1.97, uv, java 21, docker 있음. terraform 없음
- 클라우드에서 되는 설치 경로: npm registry(`npx -y node@24`), pypi(`uvx --from ast-grep-cli ast-grep`, `z3-solver`). github.com release 내려받기는 403이라 TLC(tla2tools.jar) 고정 버전을 못 받음. 그래서 형식 기법은 Z3(pypi)로 정함
- `npx @ast-grep/cli`는 클라우드에서 설치 실패. uvx 경로를 씀
- Claude Code sandbox: `.claude/settings.json`의 `sandbox` 블록은 project 설정에서 유효. docker는 `excludedCommands` 필요. 미지원 플랫폼은 기본적으로 sandbox 없이 실행(`failIfUnavailable`로 변경 가능)
- `unused/` 삭제는 사용자 확인 전이라 하지 않음
