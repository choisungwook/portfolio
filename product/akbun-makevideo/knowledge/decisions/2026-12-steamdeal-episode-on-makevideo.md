---
type: Decision
title: steamdeal 영상 타임라인을 makevideo로 만들 때 필요한 기능을 채운다
description: 기존 편집 도구로 만들던 Steam 할인 영상 타임라인을 MCP/CLI로 옮기며 오디오 트랙 8개, 글자 길이 자막 배경, 이미지 항목 렌더, PostScript 글꼴 이름, AI 트랙 음소거를 추가하고 나머지 차이를 기록한다.
tags: [makevideo, mcp, cli, subtitle, audio, steamdeal]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T00:00:00Z }
---

## 결정

* 오디오 트랙 한도 8개. 자막 트랙은 4개 유지. 비디오 트랙은 [겹치는 레이어 결정](2027-01-overlapping-layers-take-their-own-track.md)에서 8개로 늘림
* 텍스트 스타일 `background {color, paddingX, paddingY, radius}`. 줄마다 글자 폭 + 여백만큼 상자를 그림. 색의 알파 바이트가 불투명도. 이웃한 줄의 상자는 겹치지 않고 변을 공유하며, 글자를 여백만큼 안쪽에 두어 첫 줄 상자가 잘리지 않음
* `setTrackFlags`(음소거·숨김)를 AI 편집 허용 목록에 추가
* `image` 시각 항목을 영상 오버레이와 같은 배치로 렌더. 전에는 모델에만 있고 그려지지 않았음
* 글꼴 이름이 family와 맞지 않으면 PostScript 이름으로 찾음. `Pretendard-ExtraBold`로 굵기 선택
* 키프레임 frame은 타임라인 프레임이라는 점을 가이드·문서에 바로잡음(전에는 "항목 시작 기준"이라고 적혀 있었음). 디자인 템플릿 적용도 키프레임을 새 시작점으로 옮김
* 프로젝트 파일을 열 때 자막 트랙 스타일을 버리던 버그 수정(`migrate.rs`가 `subtitleStyle`을 읽지 않았음). 저장한 글꼴·배경이 다시 열어도 남음
* 정보 패널·타이틀은 투명 mov 대신 PNG 이미지 항목으로 표현
* akbun 피드백(2026-12-05): 타임라인 자막 블록 음영, Inspector 자막 음영 편집, Shift+휠 트랙 높이(가로 스크롤은 Option+휠), 툴바 가운데 정렬, + Transition 버튼·Cmd+T, 기본 트랜지션 길이 설정
* 자막 추가(akbun 2026-12-05 "자막기능"): `+ Subtitle` 버튼과 Option+S는 자막 트랙이 없으면 만들고 플레이헤드에 2초 자막을 넣음. 다음 자막과 겹치면 그 앞에서 자름. 자막 위에서는 거부. 타임라인 자막 블록 더블클릭으로 바로 입력(Enter 확정, Shift+Enter 줄바꿈, Esc 취소)
* 트랙 관리: `setTrackFlags`에 `name`(1~40자). 트랙 이름 더블클릭이나 우클릭 메뉴로 이름 변경, 우클릭 메뉴로 트랙 삭제
* 타임라인 관리: 레인 우클릭 "Close All Gaps"(뒤 간격부터 닫아 앞 간격 위치 유지), Shift+↑/↓ 이전·다음 마커 이동
* 에셋 관리: 이름 검색, 쓰이지 않는 미디어 흐리게 표시와 "unused" 표시, Remove unused로 한 번에 정리(한 번의 undo)

## 이유

* steamdeal 영상은 VO, 음악, 효과음, 전환음, 음소거한 게임 소리로 오디오 트랙 5개를 씀. 4개 한도에서는 효과음이 버려짐
* 기존 도구는 자막 트랙 스타일을 스크립트로 정할 수 없어 사람이 배경을 켰음. makevideo는 `setSubtitleStyle` 한 번으로 글꼴과 배경을 정함
* 게임 소리는 Content ID 위험 때문에 음소거 상태로 넘김. AI 경로에서 음소거가 막혀 있었음. 음소거는 되돌릴 수 있어 트랙 삭제와 달리 허용함
* 트랙 4개 한도는 video decoder 때문에 정한 값이고, 오디오 트랙은 화면을 디코드하지 않음
* 렌더된 줄의 폭은 compositor만 알기 때문에 자막 상자를 이미지로 굽지 않고 compositor가 그림
* 글꼴 굵기 필드를 새로 만들면 inspector, canvas preview, 파일 형식을 모두 고쳐야 해서 PostScript 이름으로 해결함

## 남은 차이

* 오버레이(영상·이미지)는 렌더에서 키프레임 움직임이 없음. 패널이 올라오며 나타나는 움직임은 빠짐
* 글리프 대체 글꼴이 없어, 없는 글꼴 이름을 주면 한글이 □로 나옴
* 영상 트랜지션은 디졸브만 있음. Push, Blur Dissolve, Zoom In은 디졸브로 대체
* 마커에 메모 필드와 클립 마커가 없음. 비트 메모는 타임라인 마커 이름에 넣음
* SRT 가져오기는 앱 메뉴에만 있음. 변환기가 자막 항목을 직접 만듦
