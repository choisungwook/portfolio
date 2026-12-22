# akbun-makevideo 화면 token 재조정, track 잠금, 타임라인 성능

- Branch: claude/friendly-shannon-d0btxe

## 실행 계획

- [x] 1. 화면 token을 중립 회색 사다리와 떠 있는 pane 배치로 재조정 (style*.css, designs/README.md, tokens.tokens.json)
- [x] 2. track 잠금: edit crate의 Track.locked와 잠긴 track 변경 거부, track head 버튼
- [x] 3. 타임라인 성능: waveform canvas 재사용, ruler tick을 보이는 범위만 생성
- [x] 4. 문서(README, wiki, knowledge decision), 버전 0.54.0, verify.py 실행
- [-] 5. HEVC 내보내기 — 건너뜀: encoder 시험·fallback·업로드 경로를 함께 바꿔야 하고 이 환경에서 VideoToolbox를 검증할 수 없음
- [-] 6. 없어진 미디어 다시 연결 — 건너뜀: asset id가 path hash라 id 교체가 clip 전체에 걸림. 별도 작업으로 분리

## 다음 세션이 알아야 할 것

- PR은 사용자가 요청하지 않아 만들지 않음. 만들 때 이 파일을 지움
- token 이름은 유지하고 값만 바꿈. test/design.test.js가 규칙 본문의 색 literal을 막음
- test/scripts.test.js가 src의 js·css를 1000줄로 제한함. style-timeline.css가 넘어 selected panel 구획을 style-panel.css로 분리함
- 브라우저 fallback api는 빈 문서만 돌려줌. clip이 있는 화면을 캡처하려면 로드 뒤 window.api의 editState·editApply를 fixture로 바꾸고 track head 토글을 한 번 누름
- 1시간 timeline을 최대 zoom으로 측정: ruler tick 7220개 → 18개, edit 한 번의 redraw 중앙값 약 105ms → 33ms 이하(측정 하한)
- 네이티브 monitor와 GPU 경로는 이 클라우드 세션에서 실행하지 못함. macOS 설치본에서 pane 간격과 monitor 위치 확인이 남음
