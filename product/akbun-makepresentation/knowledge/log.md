# Knowledge Update Log

## 2026-11-29

* **Creation**: [애니메이션은 도형의 등장 효과 하나이고 PPTX p:timing으로 저장](decisions/2026-11-entrance-animations-are-p-timing.md) 결정 기록.
* **Creation**: [CLI와 MCP는 앱 없이 deck crate와 페이지 렌더러를 직접 씀](decisions/2026-11-cli-and-mcp-over-the-deck-crate.md) 결정 기록.

## 2026-11-25

* **Update**: 번들 index의 okf_version을 0.3으로 변경. 0.1 형식 concept 21개의 `timestamp`와 `## Citations`를 `generated`와 `sources`로 변환. 작성자를 알 수 없어 `generated.by`는 `claude-code/unknown`으로 둠.

## 2026-11-14

* **Creation**: [저장은 디스크 fingerprint가 그대로일 때만 쓴다](decisions/2026-11-saves-are-conditional-on-the-disk-fingerprint.md) 결정 기록.
* **Creation**: [화면 색은 inline style 속성이 아니라 CSSOM으로 칠한다](decisions/2026-11-ui-colors-go-through-cssom.md) 결정 기록.
* **Creation**: [열린 덱은 경계에서 검증](decisions/2026-11-opened-decks-are-validated-at-the-boundary.md) 결정 기록.
* **Creation**: [캔버스는 바뀐 도형만 고쳐 그리고 이동 중에는 프레임당 한 번 그림](decisions/2026-11-canvas-patches-only-changed-shapes.md) 결정 기록.
* **Creation**: [댓글은 도형에 속하고 작성자 없이 표준 댓글로 저장](decisions/2026-11-comments-belong-to-shapes.md) 결정 기록.
* **Creation**: [그림 배경 제거는 테두리 기준 영역 채우기](decisions/2026-11-background-removal-is-border-flood-fill.md) 결정 기록.
* **Creation**: [인스펙터는 선택을 따르고 툴바는 도구만 둔다](decisions/2026-11-inspector-follows-selection.md) 결정 기록.
* **Update**: [텍스트 상자 높이는 글이 정한다](decisions/2026-09-text-boxes-are-as-tall-as-their-text.md)에 w·e 핸들만 제공하는 변경 반영.
* **Creation**: [새로 만드는 표는 그룹으로 묶은 셀 도형](decisions/2026-11-created-tables-are-grouped-cell-shapes.md) 결정 기록.
* **Creation**: [영역 선택은 잠긴 객체를 건너뛰고 드래그 중 실시간으로 반영](decisions/2026-11-area-selection-skips-locked-and-previews-live.md) 결정 기록.
* **Update**: [문서 프로세스와 프로필 분리](decisions/2026-09-document-process-and-profile-isolation.md)에 setup보다 먼저 오는 Opened 이벤트 처리 추가.

## 2026-09-28

* **Creation**: [발표자 노트는 PPTX notes page로 저장](decisions/2026-09-speaker-notes-are-notes-pages.md) 결정 기록.

## 2026-09-20

* **Creation**: [텍스트 상자 높이는 글이 정한다](decisions/2026-09-text-boxes-are-as-tall-as-their-text.md) 결정 기록.
* **Update**: [문서 프로세스와 프로필 분리](decisions/2026-09-document-process-and-profile-isolation.md)에 파일 없는 창의 제자리 열기와 macOS Opened 이벤트 처리 추가.
* **Update**: 이미지 테두리 없음과 제목 단계별 글자 크기 프리셋을 편집 기본값 결정에 반영.
* **Creation**: [PPTX 표는 셀별 도형으로 가져온다](decisions/2026-09-import-tables-as-cell-shapes.md) 결정 기록.

## 2026-09-06

* **Creation**: [시안의 화면 언어는 영어 기본과 한국어 선택](decisions/2026-09-proposal-ui-language.md) 결정 기록.
* **Creation**: [UI 시안의 시각 중심은 슬라이드](decisions/2026-09-proposal-keeps-slide-focus.md) 결정 기록.
* **Creation**: [문서 프로세스와 프로필 분리](decisions/2026-09-document-process-and-profile-isolation.md) 결정 기록.
* **Update**: 시스템 PNG·텍스트·개체 복사와 비동기 잘라내기 보존 조건, 파일별 설정·AI 세션 저장 경계 반영.

* **Creation**: [객체 잠금은 선택과 변경을 분리](decisions/2026-09-locks-preserve-selection.md) 결정 기록.
* **Update**: [편집 기본값](decisions/2026-08-editor-defaults-are-local-settings.md)에 색상·화살표·테두리 없음과 생성 시 적용 원칙 추가.
* **Update**: [코드 블록](decisions/2026-08-code-blocks-keep-source-metadata.md)에 내용 맞춤 측정과 비례 리사이즈 원칙 추가.
* **Creation**: [잘라내기는 복사 핸들러를 실행하고 지우는 순서로 만든다](decisions/2026-09-cut-runs-the-copy-handler.md) 결정 기록.
* **Creation**: [슬라이드의 배열 순서가 곧 z 순서다](decisions/2026-09-array-order-is-z-order.md) 결정 기록.

## 2026-08-24

* **Creation**: [슬라이드는 측정해서 문장으로 알려주고 그림도 같이 보낸다](decisions/2026-08-the-model-is-told-what-the-slide-is.md) 결정 기록.
* **Creation**: [AI 퀵 버튼은 입력창을 채우지 않고 토글로 남는다](decisions/2026-08-quick-chips-are-toggles-not-macros.md) 결정 기록.

## 2026-08-16

* **Creation**: [브라우저 편집기 파일은 변경 이유별로 분리](decisions/2026-08-browser-editor-files-follow-change-reasons.md) 결정 기록.
* **Creation**: [도형 정렬과 자석은 보이는 바깥 경계를 사용](decisions/2026-08-shape-alignment-uses-visual-bounds.md) 결정 기록.
* **Update**: [코드 블록은 편집 모델과 PPTX 표현을 분리](decisions/2026-08-code-blocks-keep-source-metadata.md)에 리사이즈와 Crop 분리 원칙 추가.
* **Creation**: [편집 기본값은 객체 종류별 로컬 설정으로 관리](decisions/2026-08-editor-defaults-are-local-settings.md) 결정 기록.
* **Creation**: [드래그는 더블클릭 편집보다 우선](decisions/2026-08-drag-wins-over-double-click-edit.md) 결정 기록.
* **Creation**: [코드 블록은 편집 모델과 PPTX 표현을 분리](decisions/2026-08-code-blocks-keep-source-metadata.md) 결정 기록.
* **Creation**: [AI 인증은 Codex를 재사용하고 대화는 앱이 소유](decisions/2026-08-ai-sessions-are-app-owned.md) 결정 기록.
* **Update**: [사용자 프리셋은 로컬 설정으로 저장](decisions/2026-08-custom-presets-are-local-settings.md)의 저장 위치를 settings.json으로 변경하고 가이드라인 설정 포함.
* **Creation**: [슬라이드 크기는 덱의 픽셀 좌표계](decisions/2026-08-slide-size-is-deck-geometry.md) 결정 기록.
* **Update**: [Shift 리사이즈는 비율과 선의 축을 유지](decisions/2026-08-shift-resize-keeps-line-axis.md)를 정사각형 변환에서 비율 유지로 뒤집음.
* **Creation**: [회전은 상자 중심의 렌더 변환이고 선택 오버레이도 같이 돈다](decisions/2026-08-rotation-is-a-render-transform.md) 결정 기록.
* **Creation**: [모든 선형 도형은 arrowStart와 arrowEnd 하나로 끝을 표현](decisions/2026-08-one-end-model-for-every-stroke.md) 결정 기록.
* **Update**: [사용자 프리셋은 로컬 설정으로 저장](decisions/2026-08-custom-presets-are-local-settings.md)에 단일 도형 우클릭 저장 흐름 추가.
* **Creation**: [전체 선택 단축키는 패널 포커스를 따름](decisions/2026-08-select-all-follows-pane-focus.md) 결정 기록.
* **Creation**: [사용자 프리셋은 로컬 설정으로 저장](decisions/2026-08-custom-presets-are-local-settings.md) 결정 기록.
* **Creation**: [삭제 단축키의 대상은 편집 영역 포커스로 결정](decisions/2026-08-delete-key-follows-editor-focus.md) 결정 기록.
* **Creation**: [Shift 리사이즈는 원래 선의 축을 유지](decisions/2026-08-shift-resize-keeps-line-axis.md) 결정 기록.
