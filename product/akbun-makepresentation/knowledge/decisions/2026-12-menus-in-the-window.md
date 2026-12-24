---
type: Decision
title: 메뉴는 창 안에 두고 시스템 메뉴에는 필요한 것만 남긴다
description: 시스템 메뉴 막대에 앱 메뉴, View, 클립보드 항목만 남긴 이유와 Undo를 넣지 않는 이유.
tags: [desktop, menu, macos]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T00:00:00Z }
---

## 결정

- File, Edit, View 메뉴는 페이지가 창 안에 그림.
- 시스템 메뉴 막대에는 앱 메뉴, 줌 항목만 있는 View, 그리고 macOS에서만 Cut·Copy·Paste·Select All이 있는 Edit을 둠.
- 시스템 Edit 메뉴에 Undo와 Redo를 넣지 않음.

## 이유

- 명령이 모두 눈앞의 덱에 관한 것이라 창 옆에 있는 편이 가깝고, 메뉴와 단축키가 같은 함수를 부름.
- WKWebView는 Cmd+C·V·X를 메뉴 막대의 단축키에서 받으므로, 이 항목이 없으면 페이지 안의 복사와 붙여넣기가 멈춤.
- 기본 Undo 항목은 Cmd+Z를 가져가 글자 undo로 처리하므로, 덱의 undo가 키를 받지 못함.
