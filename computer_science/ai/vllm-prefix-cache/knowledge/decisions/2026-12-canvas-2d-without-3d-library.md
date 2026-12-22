---
type: Decision
title: 3D 화면은 library 없이 Canvas 2D에 직접 투영한다
description: 외부 요청 없이 file://로 열리는 단일 HTML을 유지하려고 three.js 대신 원근 투영과 painter's algorithm을 직접 구현했다.
tags: [visualization, canvas]
generated: { by: claude-code, at: 2026-12-22T02:00:00Z }
---

## 결정

`sim/index.html`은 three.js 같은 library를 쓰지 않고 Canvas 2D에 상자를 직접 투영해 그린다. `engine.js`는 ES module이 아니라 일반 script로 읽고, node에서는 같은 파일을 `require`한다.

## 이유

- 핸즈온의 조건이 외부 API와 network 요청 없이 동작하는 것이다. CDN을 쓰면 조건을 어기고, library를 저장소에 넣으면 수백 KB가 추가된다.
- 그리는 대상이 축에 정렬된 상자 수백 개와 선뿐이라 깊이 정렬 후 면 세 개를 칠하는 방식으로 충분했다. 1,000개 안팎의 상자에서 끊김이 없었다.
- browser는 `file://`에서 ES module import를 CORS로 막는다. 일반 script로 전역에 올리면 web server 없이 열린다.
- browser와 node가 같은 `engine.js`를 쓰면 화면의 수치와 문서의 표가 같은 코드에서 나온다. 500 step 뒤 통계가 양쪽에서 일치하는 것을 확인했다.
