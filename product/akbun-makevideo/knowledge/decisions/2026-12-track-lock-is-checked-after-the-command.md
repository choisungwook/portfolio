---
type: Decision
title: track 잠금은 명령마다가 아니라 명령이 끝난 뒤 한 곳에서 검사한다
description: 잠긴 track의 내용을 명령 전후로 비교해 달라졌으면 되돌리고, 재생·render·undo는 잠금과 무관하게 둔 결정.
tags: [timeline, edit-model, undo]
generated: { by: claude-code/unknown, at: 2026-12-22T00:00:00Z }
sources:
  - id: lock-module
    resource: ../../workspace/src-tauri/crates/edit/src/lock.rs
    title: 잠금 검사 구현과 테스트
---

## 결정

- `Track.locked`는 `Document::apply`에서만 검사함. 명령을 적용하기 전에 잠긴 track의 clip, visual item, subtitle style, transition을 복사해 두고, 적용한 뒤 달라졌으면 그 명령의 inverse로 되돌리고 이유를 돌려줌.[^lock-module]
- 비교 대상에서 flag는 뺌. 잠긴 track도 mute, hide, 이름 변경, 잠금 해제를 할 수 있음.
- 잠긴 track은 재생과 render에 그대로 들어감.
- undo와 redo는 검사하지 않음.
- 화면은 잠긴 lane의 clip이 pointer를 받지 않게 하고 drop 대상에서 뺌. 모델의 거부는 단축키, MCP, AI 편집 계획이 만나는 경계임.

## 이유

- 명령이 수십 개이고 대부분 track을 간접적으로 건드림. V1의 ripple은 다른 모든 track을 밀고, 연결된 clip은 짝을 함께 옮기고, asset 삭제는 그 clip을 어디에 있든 지움. 명령마다 검사를 넣으면 다음에 추가하는 명령이 빠뜨림. 전후 비교는 아직 없는 명령까지 포함함.
- invariant 검사가 이미 같은 자리에서 같은 방식(적용 뒤 검사, 실패하면 inverse로 복구)으로 돌고 있어 두 번째 복구 경로를 만들지 않아도 됨.
- 잠긴 track이 없는 project는 track 목록을 한 번 훑을 뿐 아무것도 복사하지 않음. 잠금을 쓰지 않는 편집의 비용이 늘지 않음.
- 잠금의 목적은 끝낸 layer를 실수로 건드리지 않는 것이지 layer를 편집에서 빼는 것이 아님. 그래서 hide와 달리 재생과 render에 영향을 주지 않음.
- undo를 거부하면 history에 영원히 실행할 수 없는 단계가 남음. undo가 되돌리는 편집은 그 시점에 허용된 것이었음.
- ripple delete처럼 여러 track을 미는 편집은 잠긴 track이 하나라도 밀리면 전체가 거부됨. 잠긴 track만 빼고 나머지를 밀면 track 사이의 동기가 조용히 깨지므로, 거부하고 이유를 보여 주는 쪽을 택함.
