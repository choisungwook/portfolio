---
type: Decision
title: 학습지는 주차별 정적 HTML과 three.js 입체도면으로 만든다
description: 학습지 단위, 3D 표현 대상, 배포 위치, three.js 로딩 방식의 결정
tags: [worksheet, threejs, curriculum]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-15T00:00:00Z }
---

# 학습지는 주차별 정적 HTML과 three.js 입체도면으로 만든다

## 결정

- 학습지는 주차별 HTML 한 장과 허브 한 장이다. 공개 저장소 안 정적 파일로 두고 빌드 단계를 두지 않는다.
- 3D는 하드웨어 입체도면, 소프트웨어 내부 입체도면, 동작 애니메이션을 모두 다룬다.
- three.js는 CDN importmap으로 버전을 고정해 불러온다.
- 공통 코드는 `worksheets/lib/`의 ES module로 나눈다.

## 이유

학습 대상이 대부분 층으로 쌓인 구조라서, 외피를 걷고 단면을 잘라 보는 입체도면이 평면 다이어그램보다 층의 포함 관계를 잘 남긴다. batching이나 KV cache 할당처럼 시간에 따라 움직이는 주제는 구조만으로 설명되지 않아 애니메이션을 함께 둔다.

라이브러리를 저장소에 넣으면 push 전 용량 검사(1.5MB)에 걸려서 CDN을 쓴다. 26장이 같은 scene 설정과 조작을 반복하므로 공통 module로 나눠야 학습지마다 같은 코드를 복사하지 않는다.
