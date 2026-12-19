---
type: Decision
title: Practice opens plain, Keys first and Repeat off
description: The 3D view opens on the Keys close-up with only the hands, and the Repeat toggle is not remembered between launches.
tags: [ui, 3d, playback]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-19T00:00:00Z }
---

## 결정

3D 피아노는 Full body가 아니라 Keys 카메라로 열리고, 카메라 버튼도 Keys가 맨 앞이다. Keys에서는 팔과 몸을 숨기고 손만 보인다. 다른 아이콘 토글과 달리 Repeat(`#loop-on`)는 localStorage에 기억하지 않아서 앱을 켤 때마다 꺼진 상태로 시작한다.

## 이유

- 곡을 열 때마다 반복 범위가 1–8마디로 초기화된다. 그런데 Repeat가 켜진 상태로 기억되면 사용자가 켜 둔 사실을 잊은 채 다음 곡을 열고, 악보에 되돌이표가 없는데도 8마디 뒤에 처음으로 돌아간다. 사용자는 이것을 재생 버그로 보고했다(2026-12-19). 범위는 곡마다 달라서 함께 기억할 수도 없으니, 토글을 기억하지 않는 쪽을 택했다.
- 연습할 때 보는 것은 손 모양이고, 처음 화면이 마네킹 전신이면 건반이 작아진다. 손 모양을 배우는 화면에서는 건반 위를 가로지르는 팔도 방해가 되어서 Keys에는 손만 남겼다. 전신 연출은 [3D piano with virtual hands](2026-11-3d-piano-virtual-hands.md)의 Full body와 Arms 버튼으로 계속 볼 수 있다.
