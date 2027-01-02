---
type: Decision
title: 교환 파일의 클립은 따로 놓고 그림과 소리를 나눈다
description: FCPXML의 트랙을 storyline 하나로 쓰던 방식을 버리고 DaVinci Resolve에서 클립마다 편집되는 구조로 바꾼 결정.
tags: [fcpxml, export, timeline]
generated: { by: claude-code/claude-opus-5-6, at: 2027-01-02T00:00:00Z }
---

## 결정

- 전체 길이의 gap 하나를 바탕에 두고 클립을 lane에 하나씩 붙인다. 디졸브나 페이드가 걸린 클립만 gap 없는 storyline으로 묶는다.
- 그림은 `<clip><video/></clip>`, 소리는 `<clip><audio/></clip>`로 쓴다. `srcEnable`은 쓰지 않는다.
- 소리 lane은 첫 트랙이 가장 낮은 번호를 갖는다.

## 이유

DaVinci Resolve 21.2에 가져와 비교했다.

- gap이 든 storyline은 트랙 전체가 compound clip 하나로 들어와 안의 클립을 바로 고칠 수 없었다.
- `srcEnable`은 무시되어 그림 클립에 소리가, 소리 클립에 그림이 딸려 와 모든 클립이 두 번 놓였다.
- `<video>`를 clip으로 감싸지 않으면 속도 변경이 사라졌다.
- 가장 낮은 lane이 A1이 된다. 0에 가까운 번호부터 쓰면 오디오 트랙 순서가 뒤집힌다.

## 한계

- 맨 아래에 빈 비디오 트랙이 하나 생긴다. 첫 트랙을 바탕으로 쓰면 없어지지만, 나머지 클립의 시각을 첫 클립의 소스 시각으로 다시 계산해야 해서 두었다.
- 마커는 어느 위치에 써도 들어오지 않았다. 다른 편집기를 위해 파일에는 남긴다.
- 한쪽 끝의 페이드와 좌우·상하 반전은 가져오기로 확인하지 않았다.
