---
type: Decision
title: Practice opens plain, Keys first and Repeat off, fewer controls
description: The 3D view opens on the Keys close-up with only the hands, Repeat is not remembered, and controls set once leave the practice screen.
tags: [ui, 3d, playback]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-19T12:00:00Z }
---

## 결정

3D 피아노는 Full body가 아니라 Keys 카메라로 열리고, 카메라 버튼도 Keys가 맨 앞이다. Keys에서는 팔과 몸을 숨기고 손만 보인다. 다른 아이콘 토글과 달리 Repeat(`#loop-on`)는 localStorage에 기억하지 않아서 앱을 켤 때마다 꺼진 상태로 시작한다.

연습 화면에서는 한 번 정하고 다시 만지지 않는 컨트롤을 뺐다. 3D 카메라 버튼은 Keys와 Full body 두 개만 남기고 Arms, Pedals, 좌우 측면, 확대·축소, Reset 버튼과 각도 표시를 없앴다. 회전, 휠 확대, 더블클릭 복귀는 캔버스에 그대로 있다. Dynamics 선택은 Settings로 옮기고 재생 중 바뀌던 `≈p` 표시는 없앴다. 3D 안의 Sustain 버튼은 툴바 페달 아이콘과 같은 기능이라 지웠다. 2D keyboard 모드와 같은 건반 아이콘을 쓰던 Piano panel 토글은 패널 아이콘으로, 건반 모양이던 손가락 번호 아이콘은 건반 위 배지와 같은 동그라미 1로 바꿨다. 3D 손 때문에 템포가 느려지는 동안에는 템포 표시가 굵은 파란색으로 바뀌고 `· leap`이 붙는다.

## 이유

- 곡을 열 때마다 반복 범위가 1–8마디로 초기화된다. 그런데 Repeat가 켜진 상태로 기억되면 사용자가 켜 둔 사실을 잊은 채 다음 곡을 열고, 악보에 되돌이표가 없는데도 8마디 뒤에 처음으로 돌아간다. 사용자는 이것을 재생 버그로 보고했다(2026-12-19). 범위는 곡마다 달라서 함께 기억할 수도 없으니, 토글을 기억하지 않는 쪽을 택했다.
- 연습할 때 보는 것은 손 모양이고, 처음 화면이 마네킹 전신이면 건반이 작아진다. 손 모양을 배우는 화면에서는 건반 위를 가로지르는 팔도 방해가 되어서 Keys에는 손만 남겼다. 전신 연출은 [3D piano with virtual hands](2026-11-3d-piano-virtual-hands.md)의 Full body 버튼으로 계속 볼 수 있다.
- 사용자가 연습 화면의 정보가 너무 많아 인지부하가 걸린다고 했다(2026-12-19). 컨트롤 약 30개 중 재생 중에 바꾸지 않는 것부터 걷어냈다. 카메라 모드 코드(`upper`, `pedals`, `side`)는 테스트가 쓰고 있어 남겨 두었고 버튼만 없앴다.
- 템포가 저절로 느려지는 동작은 손이 제때 건반에 닿게 하려는 것이라 유지했다. 다만 이유가 툴팁에만 있으면 사용자는 템포 설정이 틀린 것으로 읽으므로, 느려지는 순간에 표시 자체에서 보이게 했다.
