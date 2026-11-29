# product/akbun-edithtmlvideo 생성 (HTML 장면 → MP4·SRT·FCPXML, 웹+Tauri)

- Branch: claude/waiting-3d34a2

## 실행 계획

- [x] 1. 기존 제품 조사 (makevideo는 타임라인 편집기, 재사용 대신 분리)
- [x] 2. workspace 골격 (Tauri + node 웹 서버, 공용 page)
- [x] 3. 렌더→ffmpeg 내보내기, SRT, FCPXML
- [x] 4. 리뷰 UI (재생·정지·영역 댓글 → comments.json)
- [x] 5. 테스트, 웹 검증, Tauri 빌드 확인
- [x] 6. README, wiki, knowledge, 인덱스 3곳, release workflow, product-versions.json

## 다음 세션이 알아야 할 것

- 요청은 다른 세션(Exaplainer 시각화 개선 조사)에서 넘어옴. 출력 폴더 계약(deck.json/tokens.json/render.html)은 미확정, 확정되면 그 세션이 알려줌
- 지금 입력 계약: 폴더의 render.html 또는 index.html, 1920x1080 canvas, 선택적으로 window.akbunScene {duration, captions, ready, seek(t)}
- [x] 7. edithtmlvideo CLI·MCP (사용자 추가 요청)
- [x] 8. makepresentation 애니메이션 + MCP·CLI (사용자 추가 요청, 같은 세션에서 진행)
- [ ] 9. 사용자: GitHub secret TAURI_SIGNING_PRIVATE_KEY_EDITHTMLVIDEO(_PASSWORD) 등록, commit·PR 지시 대기
- 서명 키: ~/.tauri/akbun-edithtmlvideo.key (비밀번호 없음)
- makepresentation 애니메이션은 실제 PowerPoint로 열어 본 확인이 아직 없음
