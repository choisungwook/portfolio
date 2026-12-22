---
type: Decision
title: native monitor는 window overlay에서 AppKit 좌표 변환을 사용한다
description: Metal view를 WebKit 내부가 아닌 window content view에 두고, page 좌표를 WKWebView의 safe area와 isFlipped로 옮긴 뒤 AppKit API로 overlay 좌표로 변환하는 결정.
tags: [makevideo, viewport, macos, appkit, gpu]
generated: { by: claude-code/unknown, at: 2026-12-22T00:00:00Z }
sources:
  - id: viewport-macos
    resource: ../../workspace/src-tauri/src/viewport/macos.rs
    title: overlay_rect, top_origin, backing_size 구현과 테스트
  - id: pr-853
    resource: "https://github.com/choisungwook/portfolio/pull/853"
---

# native monitor는 window overlay에서 AppKit 좌표 변환을 사용한다

## 결정

* Metal container를 WKWebView 하위가 아닌 window content view의 sibling overlay로 배치
* `getBoundingClientRect()` 결과는 CSS point 단위로 유지
* page 좌표의 원점은 WKWebView의 `safeAreaRect` origin. 세로 방향은 bottom-left를 가정하지 않고 WKWebView의 `isFlipped`를 물어 정함(`top_origin`)
* 그렇게 만든 rect를 `convertRect:toView:`로 overlay 좌표로 변환(`overlay_rect`).[^viewport-macos] title bar, bounds origin, ancestor transform을 손으로 다시 계산하지 않음
* native 배치 IPC는 직렬화하고 대기 중인 좌표는 최신 값만 유지
* `devicePixelRatio`는 배율 변경 신호로만 사용하고 backing size는 window에 들어간 view의 `convertRectToBacking`으로 조회

## 이유

* WebKit 내부에 Metal layer를 넣으면 WebKit compositing layer와 native layer의 좌표·clip 수명이 결합됨
* NSView 계열은 서브클래스마다 원점이 다름. WKWebView는 `isFlipped`가 YES인 top-left 원점 view라, container를 WKWebView 안으로 옮겼을 때[^pr-853] bottom-left 가정의 y flip이 이중 적용되어 monitor가 stage의 세로 거울상 위치에 붙었음. `isFlipped` 분기는 어느 부모 아래서도 같은 코드가 맞음
* `getBoundingClientRect()`는 보이는 viewport의 좌상단을 0으로 반환함. Tauri의 macOS window는 full-size content view라 WKWebView가 title bar 아래까지 뻗고 page는 그 아래에서 시작함. 이 상태에서 `bounds`와 `visibleRect`의 origin은 0이고 title bar inset은 `safeAreaRect`만 가짐. 원점을 0으로 두면 크기와 비율이 같아도 native surface만 page preview보다 위로 이동함
* `bounds.origin` 한 값을 보정해도 title bar, flipped axis, ancestor transform을 모두 설명하지 못함. AppKit view conversion은 실제 view hierarchy를 기준으로 전체 변환을 한 번에 적용
* window 밖 view의 `convertRectToBacking`은 그 window의 display scale을 모르고 main screen 값을 돌려줌. backing size는 container를 window에 넣은 뒤에 물음
* CPU preview와 GPU preview는 모두 project 비율을 유지하며 GPU 차이는 영상 비율이 아닌 native surface 배치 문제였음

## 대체안

* `translateZ(0)`과 `z-index`는 별도 native Metal view의 좌표를 수정하지 못해 제외
* CSS 좌표에 `devicePixelRatio`를 곱하는 방식은 point와 physical pixel을 혼합하므로 제외. [point 단위로 넘기는 결정](2026-08-one-geometry-in-points-for-the-monitor.md)과 같은 이유
* WKWebView `bounds.origin` 수동 보정만으로 고정하는 방식은 WebKit hierarchy 변화에 취약해 제외
