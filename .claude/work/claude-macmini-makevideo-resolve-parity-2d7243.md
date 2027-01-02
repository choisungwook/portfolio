# akbun-makevideo 0.57.0: 미디어 풀, Deliver 페이지, 글꼴 수정, CLI·MCP 대조

- Branch: claude-macmini/makevideo-resolve-parity-2d7243

## 실행 계획

- [x] 1. 기능 조사와 릴리즈 순서
- [x] 2. 자막 글꼴 수정
- [x] 3. 미디어 풀(빈, 타임라인)
- [x] 4. 타임라인 도구를 아이콘과 메뉴로 정리
- [x] 5. 페이지 탭, Deliver 대기열, View 메뉴
- [x] 6. CLI·MCP에서 모든 기능 지원
- [x] 7. 테스트와 실제 앱 화면 확인, 리뷰 1회(Important 4건 모두 수정)
- [x] 7-1. FCPXML 내보내기(앱 메뉴, CLI, MCP)
- [x] 7-3. 첫 클립에 맞춘 트랙 생성, 겹치는 레이어는 위 트랙에
- [x] 7-4. Render 메뉴를 Deliver로 통합, 저장 전 파형, 낡은 ADR 정리
- [x] 7-5. 빈 레이어 추가, 전환의 페이드·길이 손잡이·편집 거절 수정, 자석 단축키
- [x] 7-6. 앱 안 AI 제거, 자막 목록은 Captions 패널로
- [x] 7-7. 패널 크기 조절, 타임라인 시간, 트랙 높이, 모니터 여백 색, 가이드 버튼
- [ ] 7-2. DaVinci Resolve에서 가져오기 확인 (열린 프로젝트를 닫게 되므로 사용자 허락 필요)
- [ ] 8. 문서, 리뷰, PR
- [ ] 9. 릴리즈와 설치본 업데이트

## 다음 세션이 알아야 할 것

- 앱 시험은 `npm run build:alpha`로 만든 앱을 `--session parity`로 실행한다
- CLI·MCP 테스트는 로컬 소켓을 열어서 sandbox 안에서는 실패한다
- 다음 묶음: clip relink·fade 속성, 볼륨 곡선·ducking·녹음, YouTube 썸네일, Photo 페이지
