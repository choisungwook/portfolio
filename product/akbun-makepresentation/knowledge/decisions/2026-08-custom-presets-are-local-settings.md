---
type: Decision
title: 사용자 프리셋은 로컬 설정으로 저장
description: 사용자 도형 프리셋을 문서가 아닌 장치별 설정으로 관리.
tags: [desktop, editor, presets, storage]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-24T00:00:00Z }
---

## 결정

- 단일 선택 도형을 우클릭 메뉴에서 원점 기준 좌표로 정규화해 즉시 저장.
- 사용자 프리셋과 가이드라인 설정을 앱 데이터의 `profiles/<profile-id>/settings.json`에 저장.
- settings.json이 없으면 기존 localStorage 프리셋을 한 번 이전.
- 설정창에서는 프리셋 삭제만 제공하고 OK에서 삭제를 반영.
- 이미지는 저장 용량과 문서 데이터 혼입을 막기 위해 사용자 프리셋에서 제외.

## 이유

- 프리셋은 특정 프레젠테이션이 아닌 사용자 편집 환경에 속함.
- 앱 재시작과 WebView 저장소 변경에도 영구 설정 유지 필요.
- 자주 쓰는 도형을 편집 흐름을 벗어나지 않고 저장할 수 있어야 함.
- 설정창의 Cancel이 삭제 전 상태를 유지해야 함.
