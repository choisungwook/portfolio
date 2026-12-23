# akbun-onesixth: 우주를 떠다니다 달에 내리는 3D 웹 게임

- Branch: feat/akbun-onesixth

## 실행 계획

- [x] 1. 물리와 흐름(`journey.js`, `ground.js`, `camera.js`)과 회귀 테스트
- [x] 2. WebGL2 렌더링(하늘, 달, 우주인, 깃발)
- [x] 3. HUD, 조작, 소리
- [x] 4. 데스크톱과 WebKit 휴대폰 크기에서 한 바퀴 확인
- [x] 5. README, wiki, knowledge, Cloudflare 배포, 인덱스
- [x] 6. 리뷰 1회(Important 5, 사소한 개선 3, 모두 고침), commit
- [ ] 7. 사용자 확인 뒤 push와 PR. PR 직전에 이 파일을 지운다

## 다음 세션이 알아야 할 것

- 달 중심이 원점, 착륙지는 +Y 방향. 태양 방향은 고정
- iOS Simulator가 없어 WKWebView를 띄우는 Swift 스크립트로 WebKit을 확인
