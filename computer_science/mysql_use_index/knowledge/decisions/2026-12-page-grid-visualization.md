---
type: Decision
title: 시각화는 three.js 3D 대신 1칸 1 page의 2D Canvas 격자로 만든다
description: 읽은 page 수 차이를 왜곡 없이 보여 주려고 3D B+Tree를 2D 좌우 비교 격자로 바꾼 이유
tags: [mysql, visualization, index-hint]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-18T03:30:00Z }
sources:
  - id: viz
    resource: ../../viz/index.html
    title: 2D Canvas 시각화 자료
  - id: raw
    resource: ../../results/measurements.txt
    title: 시각화에 쓴 실측 원본
---

## 결정

- `viz/index.html`은 외부 라이브러리 없는 Canvas 2D 단일 파일이다. 인덱스의 page 하나를 2px 칸 하나로 그리고, 읽은 page(`disk_reads`)만큼 칠한다.
- 화면마다 같은 쿼리의 hint 없음과 hint 있음을 좌우로 놓고, 실측 ms에 비례하는 시간(실제의 4배)으로 동시에 재생한다.
- 탭은 사용 전후, 조건이 넓어진 경우, `COUNT(*)`에 PRIMARY 지정, 복사된 hint의 4개다. `optimizer_trace`와 buffer pool로 계획이 바뀌는 장면은 넣지 않는다.

## 이유

- 학습 목표는 "차이가 눈에 띄게 보이는 것"이었다. 이전 3D는 PRIMARY leaf를 64블록(1블록 약 560 page)으로 줄여서 165 page가 블록 1개로 뭉개졌다. 1칸 1 page는 축척이 없어 면적 비율이 실측 비율과 같다[^raw].
- 3D만의 이점은 PK lookup 왕복 경로 하나였고, 카메라 조작과 CDN 의존이 학습 목표와 무관한 부담이었다.
- 읽은 page가 600개 이하이면 2px 칸이 잘 보이지 않아 테두리를 그린다. 칸의 위치는 근사이고 개수만 실측이라는 점을 화면과 문서에 적는다.
- 학습자가 optimizer 내부를 몰라도 되도록 문서도 같이 줄였다. optimizer는 "통계로 고르고 틀릴 수 있다, hint는 후보만 줄인다" 수준으로만 설명하고, 원인을 확인하지 못한 buffer pool 계획 변화는 부록으로 내렸다.
