# Editor UI design

## Source of truth

- [editor-layout.svg](./editor-layout.svg): Figma에서 import 가능한 편집기 레이아웃
- [tokens.tokens.json](./tokens.tokens.json): Design Tokens Community Group 형식의 크기와 색상
- [../knowledge/decisions/index.md](../knowledge/decisions/index.md): UI 구현에 영향을 주는 결정

## Layout

- Title Bar: 좌측 메뉴, 우측 Global Action Bar
- 기본 상태: 우측 선택 패널 닫힘
- Edit page: Media Pool 420px / Source 1fr / Program 1fr / Selected Panel 280px. Media Pool은 빈과 타임라인 목록 124px, 나머지가 파일 목록
- Deliver page: Render Settings 420px / Program 1fr / Render Queue 280px. 아래 timeline은 그대로 둔다
- pane 사이 간격을 끌어 크기를 바꾼다: 왼쪽 pane, 오른쪽 pane, 두 monitor의 경계, timeline 높이. 더블클릭하면 기본 크기로 돌아간다. 작은 창에서는 왼쪽 40vw, 오른쪽 30vw를 넘지 않는다
- Page Bar: 창 맨 아래. 왼쪽 project 이름, 가운데 page tab, 오른쪽 테마 전환과 설정 아이콘
- Global Action Bar: Media Pool / Source / Inspector / Shape / Marker / Captions. Debug는 View 메뉴에서 연다
- Panel Tab Bar: 선택한 대상이 가진 속성 묶음만 표시 (Video / Audio / Transition). 묶음이 하나뿐이면 tab bar를 숨김
- Timeline: 편집 툴바 / ruler와 tracks. 툴바 왼쪽 끝은 재생 위치와 전체 길이, 오른쪽 끝은 트랙 높이와 가로 확대
- 색상 token과 시스템 글꼴은 Visual system 절을 따름

## Visual system

값의 원본은 `workspace/src/style.css`의 `:root`이고, 이 절과 코드가 다르면 코드를 따른다. token 이름은 akbun-makepresentation과 같고, 값은 0.54.0에서 영상 편집기에 맞춰 따로 정했다.

원칙:

- 시각의 중심은 monitor의 영상이다. 표면은 색조가 없는 회색이고, 색은 강조색과 clip 종류색만 가진다. 색조가 있는 바탕은 그 위에 놓인 영상, clip과 경쟁한다.
- 영역은 테두리가 아니라 밝기 차이로 구분한다. 창 바탕 `--bg` 위에 pane(Media Pool, Source Monitor, Program Monitor, Selected Panel, timeline)이 `--gutter` 6px 간격으로 떠 있고, pane은 `--radius-l` 12px 모서리의 `--panel`이다. pane 사이에는 선이 없다. 1px `--border`는 pane 안에서 반복되는 행 사이(track, 목록, sheet의 묶음)와 toolbar의 도구 묶음 사이에만 쓴다.
- lane은 pane보다 어둡다. timeline은 clip이 놓이는 홈이라, lane이 pane보다 밝으면 빈 구간이 내용처럼 보인다.
- clip은 종류색으로 채운다. video는 청회색, audio는 회록색, text와 shape는 회자색, subtitle은 모래색이다. 오래 보는 화면이라 채도를 낮추고, clip의 시작과 끝은 채움보다 한 단계 밝거나 어두운 테두리로 구분한다. subtitle만 밝은 색이라 어두운 글자를 쓴다. 채움과 글자의 명도 대비는 4.5:1 이상을 지킨다.
- control은 테두리 없는 버튼이 기본이다. 채움은 `--control`, hover는 `--hover`, 켜진 상태는 `--accent-soft` 배경에 `--accent` 글자다. track head의 target은 예외로 `--accent` 채움을 쓴다. 10px 글자라 `--accent-soft` 위에서는 켜짐이 구분되지 않는다.
- 색은 CSS 변수로만 지정한다. 규칙 본문에 hex나 rgba를 직접 쓰지 않는다. 예외는 monitor 위에 얹는 hint와 mode badge다. 영상 위에 그리므로 앱 테마를 따르지 않는다. sheet 뒤를 가리는 색은 `--backdrop`이다.
- 글자는 시스템 글꼴 13px이다. 대문자 변환과 자간 조정을 쓰지 않는다.
- 전환은 `--ease`(140ms) 하나만 쓰고 진행 막대의 폭에만 건다. 버튼 색에 걸면 테마나 page를 바꿀 때 버튼만 늦게 따라온다. `prefers-reduced-motion`에서는 전환을 없앤다.

색 token (light / dark):

| token | light | dark | 쓰는 곳 |
|---|---|---|---|
| `--bg` | `#d6d6dc` | `#141416` | 창 바탕. 메뉴바와 pane 사이 간격이 이 색이다 |
| `--panel` | `#f8f8f9` | `#222225` | pane, 메뉴, sheet, track head |
| `--panel-soft` | `#eeeef1` | `#1c1c1f` | ruler |
| `--stage` | `#e6e6ea` | `#19191b` | lane 배경 |
| `--fg` | `#17171b` | `#f4f4f6` | 본문 글자 |
| `--muted` | `#5a5a62` | `#a0a0a6` | 보조 글자 |
| `--border` | `rgba(0,0,0,.12)` | `rgba(255,255,255,.1)` | 행 사이, 도구 묶음 사이 구분선. 투명도라 어느 표면 위에서도 같은 세기다 |
| `--accent` | `#6d3fe0` | `#b197fc` | 강조, 주 버튼, 메뉴 hover 행 |
| `--accent-soft` | `rgba(109,63,224,.16)` | `rgba(177,151,252,.2)` | 켜진 버튼 배경 |
| `--on-accent` | `#ffffff` | `#1b0f3a` | 강조색 위 글자. dark의 강조색은 밝아서 같은 색조의 어두운 글자를 쓴다 |
| `--control` | `rgba(0,0,0,.06)` | `rgba(255,255,255,.08)` | 버튼, 입력, select 채움 |
| `--chip` | `#ffffff` | `#3c3c41` | 분할 control의 선택 칸 |
| `--hover` | `rgba(0,0,0,.06)` | `rgba(255,255,255,.07)` | hover 배경 |
| `--danger` | `#d41a2c` | `#ff5147` | 삭제, 경고 |
| `--danger-soft` | `rgba(212,26,44,.13)` | `rgba(255,81,71,.15)` | 경고 배경 |
| `--clip-video` | `#4a7595` | `#35617f` | video clip 채움 |
| `--clip-audio` | `#417a64` | `#33694f` | audio clip 채움 |
| `--clip-visual` | `#86627b` | `#75566c` | text, shape layer 채움 |
| `--clip-subtitle` | `#cdbf9f` | `#b5a787` | subtitle 채움. 밝은 색이라 글자만 어두운 `--clip-subtitle-ink`를 쓴다 |

값을 유지한 token: `--monitor`(전체 화면의 monitor 배경), `--select`, `--on-select`, `--mark-in`, `--mark-out`, `--clip-missing`, `--keyframe`, 크기 변수.

모양 token:

- 반경: `--radius-l` 12px(pane), `--radius` 7px(버튼, 메뉴 행), `--radius-s` 5px(입력), 메뉴와 context menu 12px, sheet 16px
- 간격: `--gutter` 6px(pane 사이, 창 가장자리)
- 그림자: `--shadow-1`(분할 control의 선택 칸), `--shadow-2`(메뉴, context menu, sheet)
- 전환: `--ease` 140ms

배치:

- 메뉴바: 창 전체 너비, 채움과 아래 구분선이 없다. pane이 떠 있는 바탕의 일부다. 메뉴 제목은 hover와 열림에서 `--hover` 배경.
- 메뉴와 context menu: 행 높이 28px, hover와 keyboard focus 행은 `--accent` 배경에 `--on-accent` 글자, 묶음 사이 구분선.
- Global Action Bar: 열린 패널의 버튼은 `--accent-soft` 배경에 `--accent` 글자. Media Pool과 Source 토글은 둘 다 기본으로 켜져 있어 켜짐을 `--control` 채움으로, 꺼짐을 `--muted` 글자로만 표시한다.
- Panel head: 12px 굵은 `--muted` 제목. 아래 테두리 없음.
- Monitor: 그림 비율 때문에 남는 자리는 `--panel`로 둔다. 어둡게 칠하면 영상에 든 검은 띠로 보인다.
- Monitor transport: Source Monitor와 Program Monitor의 재생 버튼과 timecode는 같은 높이의 한 줄에 둔다. Program Monitor는 아래 줄에 둘 control이 없으므로 transport가 두 줄 높이를 차지하되 내용은 첫 줄에 붙인다. Preview quality는 글자 라벨 대신 아이콘을 쓰고 같은 줄 오른쪽 끝에 둔다.
- Program Monitor 전체 화면에서는 `#panels`의 여백과 pane 모서리를 없앤다. 영상이 창을 채워야 하기 때문이다.
- Timeline toolbar: timeline pane 위의 평평한 한 줄이다. 도구 묶음은 자기 표면을 갖지 않고 묶음 사이의 1px `--border`로만 나뉜다. 좁은 창에서 줄이 바뀌어도 Zoom은 오른쪽 끝에 둔다. 묶음은 편집 도구(split, snap, delete, ripple delete) / clip(link, dissolve) / 추가(text, subtitle, track 메뉴) / 오른쪽 끝 Zoom. 버튼은 아이콘이고 이름은 tooltip으로 보인다. 가끔 쓰는 track 추가와 SRT 입출력은 track 메뉴 하나에 모은다. 항상 보이는 버튼이 많을수록 자주 쓰는 도구를 찾기 어렵기 때문이다.
- Track head: 이름 아래에 target(글자)과 상태 토글 아이콘을 둔다. video와 subtitle track은 hide·mute·lock, audio track은 mute·lock이다. 아이콘은 상태마다 그림이 다르다(눈/사선 그은 눈, 스피커/X 붙은 스피커, 열린 자물쇠/잠긴 자물쇠). 기본이 아닌 상태는 `--select` 채움으로 한 번 더 표시한다. tooltip은 flag 이름이 아니라 누르면 일어날 일을 적는다.
- 잠긴 lane: clip의 채도를 낮추고 pointer를 받지 않게 한다. 숨긴 lane처럼 흐리게 하지 않는다. 잠긴 track은 재생과 render에 그대로 들어가기 때문이다.
- 분할 control(`.segmented`, Panel Tab Bar): `--control` 바탕에 선택 칸만 `--chip` 배경과 `--shadow-1`.
- Sheet: 테두리 없이 `--shadow-2`. dark에서는 배경과 겹치지 않도록 1px `--border`를 남긴다.

선택 표시:

- clip 선택과 playhead는 `--select`(주황)다. clip 채움이 청회·회록·회자색이라 보라 계열 `--accent` 윤곽은 clip 색과 구분되지 않고, 주황은 네 종류색 어느 것 위에서도 구분된다.
- asset 선택은 테두리 대신 `--accent-soft` 배경.
- keyboard focus는 `--accent` 2px outline.

아이콘과 tooltip:

- 아이콘은 `index.html`의 `.icon-defs`에 둔 인라인 SVG symbol 한 벌을 쓴다. 전부 20 단위 격자에 직접 그린 도형이다. 외부 아이콘 라이브러리의 path를 복사하지 않는다. 라이선스 고지 의무가 생기기 때문이다. `currentColor` 선 굵기 1.5~1.6, 채움 없음, viewBox 20.
- Source Monitor의 control과 track head의 상태 토글은 글자 대신 아이콘으로 표시한다. Source Monitor: play/pause, mark in, mark out, video와 audio 포함 토글, insert, overwrite, append, PIP. ripple 범위 select는 선택지가 글자여야 하므로 select로 두고 앞의 라벨만 아이콘으로 바꾼다.
- video와 audio 토글은 checkbox를 그대로 두고 화면에서만 가린다. 켜짐은 `--accent-soft` 배경에 `--accent` 아이콘, 꺼짐은 `--muted` 아이콘이다.
- 글자가 없는 control은 `data-tip`에 설명을 두고 같은 문장을 `aria-label`에 둔다. 단축키는 문장에 적지 않고 `data-tip-action`에 action id를 둔다. 단축키는 Settings에서 바뀌므로 tooltip이 표시할 때 현재 키를 괄호로 붙인다.
- tooltip은 pointer를 올리고 400ms 뒤, 또는 keyboard focus에서 control 아래에 표시한다. pointer가 떠나거나 누를 때, Tab이 아닌 key를 누를 때 숨긴다. 아래 공간이 없으면 위에 표시한다. `--fg` 배경에 `--panel` 글자, 반경 `--radius-s`, 12px이다. `position: fixed`인 요소 하나를 `body`에 두어 panel의 `overflow`에 잘리지 않게 한다.
- native `title`은 tooltip과 겹쳐 표시되므로 `data-tip`이 있는 control에는 쓰지 않는다.

Inspector:

- Inspector는 선택한 대상의 속성만 표시한다. audio clip을 선택하면 audio 속성, video clip을 선택하면 video 속성이다.
- tab은 선택한 대상이 가진 묶음만 만든다. 연결된 audio가 있거나 audio가 내장된 video clip은 Video와 Audio, dissolve가 걸린 clip은 Transition이 더해진다. 처음 표시하는 tab은 선택한 track의 종류다.
- 묶음이 하나뿐이면 tab bar를 숨긴다. text, shape, subtitle, PIP layer와 audio만 있는 clip이 그렇다.
- 패널 제목은 선택한 대상의 종류다: Video clip, Audio clip, Text, Shape, Subtitle, Picture in Picture. 선택이 없으면 Inspector다.
- Video tab의 Flip은 아이콘 토글 두 개(좌우, 상하)다. Color(Brightness, Contrast, Saturation)는 접힌 구획으로 두고, 보정이 있는 clip을 선택했을 때만 펼친다. 쓰지 않는 slider 세 개가 항상 보이면 Opacity와 Blend를 찾는 데 방해가 된다.
- Audio tab의 Level loudness는 Reduce noise와 같은 checkbox 하나다. 켜면 측정하는 동안 `measuring…`, 끝나면 더하거나 뺀 양을 `+5.2 dB`처럼 옆에 표시한다. 목표 loudness나 gain을 직접 넣는 입력은 두지 않는다.
- Effects, Image, File tab은 두지 않는다. 편집할 속성 없이 이름만 표시하던 자리였다.

## Interaction

- 닫힌 Global Action을 누르면 해당 선택 패널을 연다.
- 열린 Global Action을 다시 누르면 선택 패널을 닫는다.
- 다른 Global Action을 누르면 같은 영역에서 패널 내용만 바꾼다.
- Shape 버튼은 클릭하면 playhead에 추가하고 drag하면 video track에 추가한다.
- Marker 패널은 marker를 timeline frame 오름차순으로 표시한다.
- Debug는 선택 패널 안에서 갱신하며 별도 floating aside를 만들지 않는다.
