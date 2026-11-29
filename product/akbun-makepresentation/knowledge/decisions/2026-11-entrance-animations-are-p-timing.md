---
type: Decision
title: 애니메이션은 도형의 등장 효과 하나이고 PPTX p:timing으로 저장
description: 도형마다 등장 효과(appear, fade, fly, zoom)와 클릭 번호를 두고, 발표 모드는 클릭마다 재생하며 PPTX에는 표준 p:timing으로 쓴다.
tags: [pptx, ooxml, animation, presentation]
generated: { by: claude-code/claude-opus-5-5, at: 2026-11-29T07:30:00Z }
---

## 결정

- 도형 필드 `animation: { effect, order, duration, from }`. 효과는 등장(entrance) 네 가지만 두고, 강조·퇴장·이동 경로·전환은 두지 않음.
- `order`는 1부터 시작하는 클릭 번호. 같은 번호의 도형은 같은 클릭에 함께 나타남. 새로 지정하면 슬라이드의 다음 클릭이 기본값.
- 발표 모드에서 다음 키는 남은 클릭을 먼저 재생하고, 이전 키는 클릭을 하나씩 되돌림. 슬라이드 처음에서 이전으로 가면 앞 슬라이드를 모든 효과가 보인 상태로 보여 줌. 번호 이동, Home, End, 개요는 슬라이드 처음으로 감.
- 렌더러는 `build`보다 늦은 클릭의 도형을 빼고, 방금 도달한 클릭의 도형만 `<g data-enter>`로 감쌈. 움직임은 발표 화면이 Web Animations(`element.animate`)로 붙임.
- 그룹에 든 도형은 애니메이션을 두지 않음. Inspector에서 숨기고, 저장할 때도 timing 대상으로 쓰지 않음.
- PPTX에는 슬라이드의 `p:timing`(mainSeq, 클릭마다 par 한 묶음, PowerPoint 프리셋 id appear 1, fly 2, fade 10, zoom 53)으로 씀. 읽을 때는 등장 효과만 골라 `spTgt spid`를 그 파일의 `cNvPr id`로 도형에 다시 붙이고, 그 id는 읽기가 끝나면 버림.

## 이유

- 발표 영상 파이프라인이 "단계마다 요소가 나타나는" 흐름을 필요로 했고, 클릭 단위 등장이 그 최소 단위였음. 효과를 늘리면 PPTX 양방향 변환 범위가 같이 늘어남.
- CSP가 `style-src 'self'`라 SVG 마크업에 style 속성을 넣으면 설치본에서 막힘([UI 색은 CSSOM으로](2026-11-ui-colors-go-through-cssom.md)). 그래서 마크업에는 표시만 두고 움직임은 스크립트 API로 붙임. 편집 캔버스, 썸네일, PDF는 `build` 없이 그려서 모든 도형이 그대로 보임.
- 표준 `p:timing`이면 PowerPoint와 Keynote에서도 같은 순서로 재생됨. 댓글과 달리 timing에는 도형 id가 있어 위치 대신 id로 정확히 되찾을 수 있음. 다른 도구가 쓴 강조·퇴장 효과는 이 모델에 없어 열 때 버려지고, 다시 저장하면 사라짐.
- PowerPoint는 그룹을 한 객체로 움직이므로, 그룹 안 도형을 timing 대상으로 쓰면 파일 복구를 요구할 수 있음.
- 클릭 번호는 읽을 때 `cond delay="indefinite"`(클릭 묶음 시작)를 세어 정함. 강조 효과만 든 클릭도 번호를 차지해야 뒤 등장 효과의 순서가 맞음.
- 실제 PowerPoint로 연 확인은 아직 하지 않았음. 생성 XML은 well-formed이고 이 앱의 읽기로 왕복함.
