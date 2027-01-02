---
type: Decision
title: 화면 token은 akbun-makepresentation과 이름을 맞추고 값은 영상 편집기에 맞춰 따로 둔다
description: 0.51.0에서 token 이름과 값을 makepresentation에 맞췄고, 0.54.0에서 이름은 유지한 채 값을 색조 없는 회색 사다리와 clip 종류색으로 바꾼 결정. 0.57.0에서 clip 채도를 낮추고 다크를 기본으로 둠.
tags: [ui, design-tokens, css]
generated: { by: claude-code/claude-opus-5-6, at: 2027-01-02T00:00:00Z }
sources:
  - id: discussion-1466
    resource: https://github.com/choisungwook/portfolio/discussions/1466
    title: akbun-makepresentation 디자인 설정 (0.30.1 기준)
---

## 결정

- `workspace/src/style.css`의 `:root`는 makepresentation과 같은 token 이름(`--muted`, `--panel-soft`, `--on-accent`, `--control`, `--chip`, `--hover`)을 씀.[^discussion-1466] 값은 0.54.0부터 이 앱이 따로 가짐. 현재 값과 배치 규칙은 [designs/README.md](../../designs/README.md)의 Visual system 절에 있음.
- 표면은 색조가 없는 회색이고 밝기 순서는 `--stage`(lane) < `--bg`(dark에서는 가장 어두움) < `--panel`(pane)임. pane은 `--bg` 위에 6px 간격으로 떠 있고 pane 사이에는 선을 두지 않음.
- clip은 채도를 낮춘 종류색(청회, 회록, 회자, 모래)으로 채움. 글자와 채움의 명도 대비는 4.5 이상이고, subtitle만 채움이 밝아 어두운 글자를 씀.
- 기본 테마는 다크임. 전환은 Settings와 Page Bar의 아이콘 두 곳에 둠.
- `--border`는 불투명한 색이 아니라 검정 또는 흰색의 투명도로 둠.
- clip 선택과 playhead는 `--accent`가 아니라 `--select`(주황)를 유지함.
- keyboard focus는 `--accent-soft` ring이 아니라 `--accent` 2px outline을 유지함.
- hover는 `--control` 채움을 바꾸지 않고 `background-image`로 `--hover`를 한 겹 얹음.
- track head의 hide·mute·lock은 글자 chip이 아니라 상태마다 그림이 다른 아이콘으로 표시함.

## 이유

- token 이름이 같으면 한쪽에서 고친 control 패턴을 다른 쪽에 이름을 바꾸지 않고 옮길 수 있음. 이름을 유지한 이유임.
- 값을 따로 둔 이유는 두 앱이 보여 주는 것이 다르기 때문임. 슬라이드 편집기는 밝은 종이 한 장을 보여 주고, 영상 편집기는 어두운 영상과 여러 색의 clip을 한 화면에 올림. 푸른 기가 도는 회색 바탕과 연한 clip 채움은 그 위의 영상, clip 색과 경쟁했음.
- pane 사이의 1px 선을 없애고 밝기 차이로 나눈 뒤로는 lane이 pane보다 밝으면 빈 구간이 내용처럼 보였음. lane을 가장 어두운 쪽에 둔 이유임.
- `--border`가 불투명하면 `--panel`, `--stage`, `--bg` 중 한 표면에서만 알맞은 세기가 됨. 투명도로 두면 세 표면에서 같은 세기로 보임.
- 진한 채움은 clip이 수십 개 놓인 타임라인을 오래 볼 때 눈이 피로했고 monitor의 영상보다 먼저 보였음. 채도를 낮추면 종류는 구분되면서 영상이 앞에 남음.
- 색을 판단하는 화면이라 주변이 어두운 편이 유리함. 시스템 설정을 따르는 기본값은 밝은 화면에서 시작하게 만들었음.
- clip 채움이 청회·회록·회자색이라 보라 계열 `--accent` 윤곽은 선택된 clip과 선택되지 않은 clip을 구분하지 못함. 주황은 네 종류색 어느 것 위에서도 구분됨.
- `--accent-soft`는 dark에서 `--panel`과 명도 차이가 작아 focus 위치를 알리기 어려움.
- `--control`과 `--hover`는 값이 거의 같아 채움을 교체하면 hover가 눈에 띄지 않음. 겹쳐야 차이가 생김.
- monitor 위의 hint와 mode badge는 영상 위에 그리므로 앱 테마 token을 쓰지 않고 고정색을 씀.
- track head에 lock이 더해지면서 글자 chip 네 개(target, hide, mute, lock)가 132px 폭에 들어가지 않았음. 폭을 넓히면 timeline이 줄어들어 아이콘으로 바꿨고, 켜짐과 꺼짐을 색만으로 구분하지 않도록 상태마다 다른 그림을 씀.
- lane 배경에 깔려 있던 `--grid` 세로선은 `background-size`가 1px 폭으로 반복되어 lane 전체를 `--grid` 색으로 칠하고 있었음. 예전에는 `--grid`와 `--stage`가 거의 같은 색이라 드러나지 않았고, `--grid`를 투명도로 바꾸면서 드러나 그 배경을 없앰.
