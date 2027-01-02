# akbun-makevideo 0.57.0: 미디어 풀, Deliver 페이지, 글꼴 수정, CLI·MCP 대조

- Branch: claude-macmini/makevideo-resolve-parity-2d7243

## 실행 계획

- [x] 1. 기능 조사와 릴리즈 순서
- [x] 2. 자막 글꼴 수정
- [x] 3. 미디어 풀(빈, 타임라인)
- [x] 4. 타임라인 도구를 아이콘과 메뉴로 정리
- [x] 5. 페이지 탭, Deliver 대기열, View 메뉴
- [x] 6. CLI·MCP에서 모든 기능 지원
- [ ] 7. 테스트와 실제 앱 화면 확인
- [ ] 8. 문서, 리뷰, PR
- [ ] 9. 릴리즈와 설치본 업데이트

## 다음 세션이 알아야 할 것

- 앱 시험은 `npm run build:alpha`로 만든 앱을 `--session parity`로 실행한다
- CLI·MCP 테스트는 로컬 소켓을 열어서 sandbox 안에서는 실패한다
- 다음 묶음: 앱 안 AI 제거, clip relink·fade 속성, 볼륨 곡선·ducking·녹음, YouTube 썸네일, Photo 페이지
