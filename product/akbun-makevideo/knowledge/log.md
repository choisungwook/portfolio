# Knowledge Update Log

## 2026-12-22

* [라우드니스 평준화는 한 번 측정한 고정 gain으로 적용한다](decisions/2026-12-loudness-levelling-is-a-measured-fixed-gain.md) 기록.
* [clip 반전은 decoder에서, 색 보정은 LUT 표에 구워서 적용한다](decisions/2026-12-clip-picture-reuses-the-decoder-and-the-lut.md) 기록.
* [track 잠금은 명령마다가 아니라 명령이 끝난 뒤 한 곳에서 검사한다](decisions/2026-12-track-lock-is-checked-after-the-command.md) 기록.
* [화면 token은 akbun-makepresentation과 이름을 맞추고 값은 영상 편집기에 맞춰 따로 둔다](decisions/2026-11-ui-follows-makepresentation-visual-system.md) 갱신. 0.54.0에서 값을 따로 두기로 하면서 제목과 결정, 이유를 고침.
* [YouTube 업로드는 채널마다 OAuth 승인을 따로 받고 토큰을 앱 설정 폴더에 둔다](decisions/2026-12-youtube-upload-is-one-authorization-per-channel.md) 기록.
* [native monitor는 window overlay에서 AppKit 좌표 변환을 사용한다](decisions/2026-08-native-monitor-is-a-window-overlay.md) 갱신. 같은 좌표 변환을 따로 적던 "CSS viewport 원점은 native bounds origin에서 시작한다"와 "native view 좌표는 superview에게 원점을 물어본다"를 합치고 두 파일을 삭제. 원점을 `bounds.origin`이 아닌 `safeAreaRect`로, container 위치를 WKWebView 안이 아닌 window overlay로 현재 코드에 맞춤. 이 log의 예전 항목 링크도 합친 파일로 옮김.
* [preview 배치는 한 곳에서 계산하고 point 단위로 넘긴다](decisions/2026-08-one-geometry-in-points-for-the-monitor.md)의 source 경로를 합친 파일로 수정.
* [계측 하네스는 자기 지연과 재시작 지연을 대상의 실패로 세지 않는다](decisions/2026-08-harness-does-not-count-its-own-delay.md)의 깨진 quality 링크 수정.
* [steamdeal 영상 타임라인을 makevideo로 만들 때 필요한 기능을 채운다](decisions/2026-12-steamdeal-episode-on-makevideo.md) 갱신. 남은 차이에서 이미 해소된 두 항목(트랙 이름 지정 명령, Inspector 자막 배경 설정)을 지우고 `status: draft`를 뺌.
* decisions index 정리. 제목을 frontmatter와 맞추고 목록 안 빈 줄과 순서를 고침.

## 2026-12-20

* [로컬 MCP](decisions/2026-09-local-mcp-checkpoints.md)에 렌더 작업과 출력 경로의 동시 사용 방지 및 결과 대조 기준을 기록했다.

* [로컬 MCP](decisions/2026-09-local-mcp-checkpoints.md)에 세션별 연결과 복구 격리, 빈, 타임라인 버전과 소스 조정, 480p 검토 출력을 추가했다.

## 2026-12-05

* [오디오 게이트는 목표 채움에서 열고 링이 비었을 때만 닫는다](decisions/2026-12-audio-gate-opens-at-target-closes-on-drain.md) 기록. 실제 앱 trace(`AKBUN_MAKEVIDEO_PLAYBACK_TRACE`) 전후 수치를 남김.
* [재생 스케줄러는 콜백 사이를 보간한 클럭을 읽는다](decisions/2026-12-scheduler-reads-an-interpolated-clock.md) 기록. 가상 스피커와 실제 출력 장치(`present-soak --device`) 측정을 함께 남김.
* [steamdeal 영상 타임라인을 makevideo로 만들 때 필요한 기능을 채운다](decisions/2026-12-steamdeal-episode-on-makevideo.md) 기록. 오디오 트랙 한도 8개, 자막 배경, 이미지 항목 렌더, PostScript 글꼴 이름, AI 트랙 음소거 추가. 키프레임 frame 기준 문서 정정. 프로젝트를 열 때 자막 트랙 스타일이 사라지던 버그 수정. 자막 추가 버튼·Option+S, 타임라인 더블클릭 자막 입력 추가. 트랙 이름 변경·삭제, 간격 일괄 닫기, 마커 이동, 미디어 검색·미사용 정리 추가.

## 2026-11-25

* **Update**: 번들 index의 okf_version을 0.3으로 변경. 0.1 형식 concept 20개의 `timestamp`와 `## Citations`를 `generated`와 `sources`로 변환. 작성자를 알 수 없어 `generated.by`는 `claude-code/unknown`으로 둠.

## 2026-11-14

* [Inspector는 타임라인에서 선택한 대상의 속성만 표시한다](decisions/2026-08-inspector-follows-timeline-media.md) 갱신. 선택이 가진 묶음만 tab으로 만들고 Effects, Image, File tab을 삭제. 0.2 형식으로 옮김.
* [화면 token은 akbun-makepresentation과 같은 이름과 값을 쓴다](decisions/2026-11-ui-follows-makepresentation-visual-system.md) 기록.

## 2026-11-08

* [잡음 제거 강도는 감쇠량과 잡음 바닥을 함께 올린다](decisions/2026-11-denoise-strength-sets-the-noise-floor.md) 기록.
* [AI media 작업이 분석부터 편집 적용까지 소유한다](decisions/2026-09-ai-media-jobs-own-the-apply-boundary.md) 갱신. 군더더기 말 제거는 검토 후 적용하는 예외 추가.
* [Rust 모듈은 테스트를 빼고 1000줄을 넘기지 않는다](decisions/2026-11-rust-modules-stay-under-1000-lines.md) 기록.
* [프록시는 해상도뿐 아니라 decode와 seek 비용을 줄인다](decisions/2026-09-proxy-targets-decode-and-seek-cost.md)에 하드웨어 디코드, 동시 생성, 사용 순서 우선을 추가하고 0.2 형식으로 옮김.
* [updater 공개키는 서명 secret과 같은 키쌍에서 가져온다](decisions/2026-11-updater-key-matches-signing-secret.md) 기록.

## 2026-09-17

* [로컬 MCP와 복구 지점](decisions/2026-09-local-mcp-checkpoints.md) 기록.

* [Astra 편집 제안과 표본 B-roll 설명](decisions/2026-09-astra-proposals-and-sampled-broll.md) 기록.
* Codex 문맥 규칙을 일반 대화와 편집·시각 분석으로 구분.

## 2026-09-05

* [Codex AI 세션은 앱이 제한된 로컬 데이터로 소유한다](decisions/2026-09-codex-ai-sessions-are-app-owned.md) 결정 기록. Codex thread와 앱의 세션·이미지 보관 경계를 분리함.
* [clip 속도는 source 범위를 바꾸지 않고 timeline 길이를 결정한다](decisions/2026-09-clip-speed-derives-duration.md) 결정 기록. source trim을 유지하고 preview와 render의 duration·pitch·fade 해석을 통일함.

## 2026-09-04

* [Program Monitor 전체 화면은 편집 레이아웃을 숨겨 보존한다](decisions/2026-09-program-monitor-fullscreen-preserves-layout.md) 결정 기록. 전체 화면 진입 전 panel과 timeline 상태를 CSS 전환으로 유지함.
* [page controller는 의존성과 공개 경계를 선언한다](decisions/2026-09-page-controllers-declare-boundaries.md) 결정 기록. classic script 전역을 factory 하나로 제한하고 의존성을 생성 시점에 전달함.
* [Source monitor의 in-out은 재생 경계다](decisions/2026-09-source-monitor-range-is-playback-boundary.md) 결정 갱신. 선택 범위를 preview 재생 경계와 timeline drag 삽입 범위로 사용함.
* [타임라인 드래그 중 compositor 상태 전환을 미룬다](decisions/2026-09-timeline-drag-defers-compositor.md) 결정 기록. pointer-down에서 exact frame 재합성과 반복 배치 읽기를 제외하고 지연 수치를 노출함.

## 2026-09-02

* [filter graph 렌더는 정적 visual만 rasterize한 still로 굽는다](decisions/2026-08-graph-render-overlays-rasterized-stills.md) 결정 갱신. video paint가 정적 overlay로 굳지 않도록 CPU 설정에서도 프레임 합성 경로를 사용하고 장기 decoder를 재사용함.

## 2026-09-01

* [프록시는 해상도뿐 아니라 decode와 seek 비용을 줄인다](decisions/2026-09-proxy-targets-decode-and-seek-cost.md) 결정 기록. 1080p 비직접 재생 코덱과 긴 GOP 원본을 판정 대상에 넣고 프록시에 0.5초 키프레임을 강제함.

## 2026-08-23

* [계측 하네스는 자기 지연과 재시작 지연을 대상의 실패로 세지 않는다](decisions/2026-08-harness-does-not-count-its-own-delay.md) 결정을 루트 knowledge에서 옮겨 옴. akbun-makevideo의 프레임 공급 계측에서 나온 판단이라 여기에 둠.

## 2026-08-22

* [monitor는 패널을 채우고 source monitor는 에셋 비율로 맞춘다](decisions/2026-08-monitor-fills-the-panel.md) 결정 기록. 그림이 패널에 못 미치던 원인을 여백과 이중 레터박스로 좁히고, 두 monitor의 행이 어긋나던 것을 subgrid 공유로 바꿈.

## 2026-08-19

* [Inspector는 타임라인에서 선택한 미디어 트랙을 따른다](decisions/2026-08-inspector-follows-timeline-media.md) 결정 기록. 연결된 영상과 오디오의 속성 대상과 기본 탭을 타임라인 선택에 맞춤.

## 2026-08-12

* [native monitor는 window overlay에서 AppKit 좌표 변환을 사용한다](decisions/2026-08-native-monitor-is-a-window-overlay.md) 결정 기록. GPU preview 오프셋을 WebKit 내부 layer 문제가 아닌 window overlay 좌표 변환 문제로 분리함.
* [CSS viewport 원점은 native bounds origin에서 시작한다](decisions/2026-08-native-monitor-is-a-window-overlay.md) 결정 기록. 같은 크기의 media element와 native surface가 세로로 어긋난 원인을 WKWebView bounds origin 누락으로 좁힘.

## 2026-08-11

* [preview 배치는 한 곳에서 계산하고 point 단위로 넘긴다](decisions/2026-08-one-geometry-in-points-for-the-monitor.md) 결정 기록. native monitor가 preview 밖에 그려지고 비율이 어긋나던 원인을 좌표 왕복과 크기만 보는 관찰자로 좁히고 geometry.js로 계산을 모음.

## 2026-08-10

* [첫 영상은 빈 기본 프로젝트의 canvas 비율을 정한다](decisions/2026-08-first-video-defines-default-canvas-shape.md) 결정 기록. 9:16 영상이 기본 16:9 preview에서 과도하게 축소된 사례를 바탕으로 비율 자동 채택 범위를 정함.
* [native view 좌표는 superview에게 원점을 물어본다](decisions/2026-08-native-monitor-is-a-window-overlay.md) 결정 기록. WKWebView의 isFlipped가 YES인 것을 실측으로 확인하고 viewport 변환을 superview 질의로 바꿈.
* [filter graph 렌더는 rasterize한 still을 overlay로 굽는다](decisions/2026-08-graph-render-overlays-rasterized-stills.md) 결정 기록. CPU 렌더와 폴백이 text/shape를 조용히 떨어뜨리던 문제의 해법 선택을 남김.

## 2026-08-09

* [그래픽 장치를 쓰는지 하나로 preview와 playback과 render를 함께 정한다](decisions/2026-08-one-axis-for-the-graphics-device.md) 결정 기록. 불가능한 설정 조합을 없애고 판정을 한 쌍의 함수로 모음.
* [재생 끊김은 경로별 계측으로 원인을 분리](decisions/2026-08-playback-stutter-is-measured-by-stage.md)에 결과 절 추가. 계측이 가리킨 원인과 그 해결을 남김.
* [경계 stub은 실제 API 이름만 가진다](decisions/2026-08-seam-stubs-carry-only-real-api-names.md) 결정 기록. preview와 라우터가 이름을 공유하는 자리에서 stub이 없는 메서드를 통과시킨 사례를 남김.
* [재생 끊김은 경로별 계측으로 원인을 분리](decisions/2026-08-playback-stutter-is-measured-by-stage.md) 결정 기록. native surface 전환 뒤에는 원인 수치를 먼저 확인하고 구조 변경 여부를 판단함.
