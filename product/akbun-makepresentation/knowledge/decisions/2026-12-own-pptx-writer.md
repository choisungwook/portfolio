---
type: Decision
title: pptx는 라이브러리 없이 직접 읽고 쓴다
description: deck crate가 OOXML의 필요한 부분만 다루고, 모르는 도형은 편집할 수 있는 형태로 낮춘 이유.
tags: [desktop, pptx, ooxml]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T00:00:00Z }
---

## 결정

- 쓰기는 문자열 템플릿으로 zip part를 만들고, 읽기는 quick-xml로 슬라이드를 훑어 편집기가 아는 것만 남김.
- 편집기가 모르는 preset 도형은 외곽 사각형으로 바꿔 슬라이드를 계속 편집할 수 있게 함.
- group과 theme color는 읽어서 해석함.

## 이유

- 편집기 모델과 DrawingML 사이의 변환이 실제 작업량이고, 라이브러리를 써도 이 변환은 직접 써야 함.
- OOXML 전체를 모델링한 Rust crate는 아직 어리거나 매우 큼.
- 어떤 도형을 어떻게 낮추는지가 우리 코드에 드러남.
