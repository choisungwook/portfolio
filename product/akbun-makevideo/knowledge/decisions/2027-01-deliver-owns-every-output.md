---
type: Decision
title: 밖으로 내보내는 일은 모두 Deliver 페이지에 둔다
description: Render 메뉴를 없애고 영상, 타임라인, 자막, YouTube 출력을 Deliver 한곳에 모은 결정.
tags: [ui, menu, deliver]
generated: { by: claude-code/claude-opus-5-6, at: 2027-01-02T00:00:00Z }
---

## 결정

- 위쪽 메뉴에는 Render를 두지 않는다. 영상 렌더, 취소, FCPXML, SRT, YouTube 업로드는 Deliver 페이지에서 시작한다.
- Project 메뉴에는 가져오기만 남긴다. Deliver는 아래 page tab, View 메뉴, Cmd+E로 연다.
- 새 출력 형식도 Deliver의 Other outputs에 더한다.
- 메뉴 막대는 macOS 메뉴가 아니라 페이지의 HTML로 둔다.

## 이유

- 같은 일을 하는 입구가 메뉴와 페이지에 나뉘어 있으면 어느 쪽에 기능이 있는지 매번 찾게 된다.
- 취소와 진행률은 대기열 옆에 있어야 무엇을 취소하는지 보인다.
- macOS 메뉴를 쓰면 명령 목록이 Rust와 페이지에 하나씩 생겨 서로 달라진다. 페이지에 두면 `renderer-wiring.js`의 `actions` 하나를 메뉴, 버튼, 단축키가 함께 쓰고 브라우저에서도 화면을 확인할 수 있다. 대신 macOS 메뉴 검색에는 나오지 않는다.
