# Decisions

## 목록

* [전환은 편집을 막지 않고 클립을 따라간다](2027-01-transitions-never-refuse-an-edit.md) - 명령이 끝난 뒤 한 곳에서 전환을 옮기고 줄이고 빼는 결정.
* [밖으로 내보내는 일은 모두 Deliver 페이지에 둔다](2027-01-deliver-owns-every-output.md) - Render 메뉴를 없애고 영상, 타임라인, 자막, YouTube 출력을 Deliver 한곳에 모은 결정.
* [파형은 저장 전에도 만들고 제곱근 높이로 그린다](2027-01-waveforms-show-before-the-first-save.md) - 저장하지 않은 프로젝트의 파형은 메모리에 두고, 보통 크기의 소리도 보이게 그리기로 한 결정.
* [겹치는 레이어는 한 트랙에 포개지 않고 위 트랙에 놓는다](2027-01-overlapping-layers-take-their-own-track.md) - 글자·도형·PiP를 비어 있는 위쪽 비디오 트랙에 놓고, 이미 겹친 항목은 트랙 안에서 줄을 나눠 보여 주기로 한 결정.
* [열린 타임라인 하나를 프로젝트 본문에 두고 대기열은 편집 사본을 가진다](2027-01-one-open-timeline-and-queued-copies.md) - 여러 타임라인을 보관함으로 두어 렌더와 편집 경로를 그대로 쓰고, 출력 작업은 추가한 순간의 프로젝트를 복사해 담은 결정.
* [라우드니스 평준화는 한 번 측정한 고정 gain으로 적용한다](2026-12-loudness-levelling-is-a-measured-fixed-gain.md) - 레벨을 따라가는 filter 대신 측정한 배수 하나를 저장해 재생 위치와 무관하게 preview와 render를 맞춘 결정.
* [clip 반전은 decoder에서, 색 보정은 LUT 표에 구워서 적용한다](2026-12-clip-picture-reuses-the-decoder-and-the-lut.md) - compositor에 단계를 더하지 않고 두 backend가 이미 쓰는 경로로 반전과 밝기·대비·채도를 처리한 결정.
* [track 잠금은 명령마다가 아니라 명령이 끝난 뒤 한 곳에서 검사한다](2026-12-track-lock-is-checked-after-the-command.md) - 잠긴 track의 내용을 전후로 비교해 되돌리고 재생·render·undo는 잠금과 무관하게 둔 결정.
* [YouTube 업로드는 채널마다 OAuth 승인을 따로 받고 토큰을 앱 설정 폴더에 둔다](2026-12-youtube-upload-is-one-authorization-per-channel.md) - 브랜드 계정 선택을 Google 동의 화면에 맡기고, 연결한 채널 목록과 기본 채널을 0600 파일에 저장한 결정.
* [오디오 게이트는 목표 채움에서 열고 링이 비었을 때만 닫는다](2026-12-audio-gate-opens-at-target-closes-on-drain.md) - 게이트가 초당 수십 번 닫혀 재생이 끊기고 0.977배로 느려지던 문제.
* [재생 스케줄러는 콜백 사이를 보간한 클럭을 읽는다](2026-12-scheduler-reads-an-interpolated-clock.md) - 클럭의 10.67 ms 격자가 프레임 표시 시각을 묶던 문제와 보간의 한계.
* [steamdeal 영상 타임라인을 makevideo로 만들 때 필요한 기능을 채운다](2026-12-steamdeal-episode-on-makevideo.md) - 오디오 트랙 8개, 자막 배경, 이미지 항목 렌더, PostScript 글꼴 이름, AI 트랙 음소거와 남은 차이.
* [화면 token은 akbun-makepresentation과 이름을 맞추고 값은 영상 편집기에 맞춰 따로 둔다](2026-11-ui-follows-makepresentation-visual-system.md) - 색조 없는 회색 사다리, 떠 있는 pane, 채도를 낮춘 clip 종류색, 다크 기본과 track head 아이콘으로 바꾼 결정.
* [잡음 제거 강도는 감쇠량과 잡음 바닥을 함께 올린다](2026-11-denoise-strength-sets-the-noise-floor.md) - afftdn 잡음 추적을 끄고 강도로 nr과 nf를 정한 측정 결과.
* [updater 공개키는 서명 secret과 같은 키쌍에서 가져오고 release가 key id를 검사한다](2026-11-updater-key-matches-signing-secret.md) - 공개키 불일치로 업데이트가 조용히 실패한 뒤 release에 key id 검사를 둔 결정.
* [Rust 모듈은 테스트를 빼고 1000줄을 넘기지 않는다](2026-11-rust-modules-stay-under-1000-lines.md) - 큰 파일을 tests.rs 분리와 주제별 하위 모듈로 나누는 상한과 방식.
* [외부 AI 편집은 로컬 MCP와 영속 복구 지점을 사용한다](2026-09-local-mcp-checkpoints.md) - 외부 AI 편집과 앱 재시작 후 복구 경계.
* [Astra 편집은 검토 가능한 명령 제안과 표본 B-roll 설명을 사용한다](2026-09-astra-proposals-and-sampled-broll.md) - 검토·원자적 적용·디자인 재사용 경계.
* [AI media 작업이 분석부터 편집 적용까지 소유한다](2026-09-ai-media-jobs-own-the-apply-boundary.md) - 전사와 무음 분석의 취소, revision 검사, 단일 undo 적용 경계를 정한 결정.
* [Codex AI 세션은 앱이 제한된 로컬 데이터로 소유한다](2026-09-codex-ai-sessions-are-app-owned.md) - Codex thread와 앱의 로컬 대화 저장 경계를 분리한 결정.
* [PIP와 디졸브는 기존 compositor placement로 합성한다](2026-09-overlays-and-transitions-share-the-compositor.md) - PIP와 디졸브를 기존 preview/export 합성 경로에 연결하는 결정.
* [clip 속도는 source 범위를 바꾸지 않고 timeline 길이를 결정한다](2026-09-clip-speed-derives-duration.md) - source in-out을 유지하고 duration을 speed에서 파생하는 결정.
* [Program Monitor 전체 화면은 편집 레이아웃을 숨겨 보존한다](2026-09-program-monitor-fullscreen-preserves-layout.md) - Cmd+F와 Esc가 layout 상태를 바꾸지 않고 Program Monitor 표시만 전환하는 결정.
* [page controller는 의존성과 공개 경계를 선언한다](2026-09-page-controllers-declare-boundaries.md) - no-build classic script를 factory controller로 나누고 생성 시 의존성과 반환 API를 명시한 결정.
* [Source monitor의 in-out은 재생 경계다](2026-09-source-monitor-range-is-playback-boundary.md) - asset preview를 선택 구간 안으로 제한하고 scrub bar에서 구간 밖을 구분한 결정.
* [타임라인 드래그 중 compositor 상태 전환을 미룬다](2026-09-timeline-drag-defers-compositor.md) - drag 시작 경로에서 exact frame 재합성과 반복 배치 읽기를 제외한 결정.
* [프록시는 해상도뿐 아니라 decode와 seek 비용을 줄인다](2026-09-proxy-targets-decode-and-seek-cost.md) - 코덱과 키프레임 간격을 해상도와 함께 판정하고 프록시에 짧은 GOP를 강제한 결정.
* [Inspector는 타임라인에서 선택한 대상의 속성만 표시한다](2026-08-inspector-follows-timeline-media.md) - 연결된 clip의 Video와 Audio를 분리하고 선택이 가진 묶음만 tab으로 만드는 결정.
* [native monitor는 window overlay에서 AppKit 좌표 변환을 사용한다](2026-08-native-monitor-is-a-window-overlay.md) - GPU surface를 WebKit hierarchy에서 분리하고 page 좌표를 safe area와 isFlipped로 옮긴 뒤 AppKit에 변환을 맡긴 결정.
* [첫 영상은 빈 기본 프로젝트의 canvas 비율을 정한다](2026-08-first-video-defines-default-canvas-shape.md) - 첫 영상 비율을 채택하되 기본 긴 변 해상도를 유지하는 결정.
* [filter graph 렌더는 정적 visual만 rasterize한 still로 굽는다](2026-08-graph-render-overlays-rasterized-stills.md) - 정적 text/shape는 자체 raster를 overlay하고 video paint는 프레임 합성 경로로 보내는 결정.
* [그래픽 장치를 쓰는지 하나로 preview와 playback과 render를 함께 정한다](2026-08-one-axis-for-the-graphics-device.md) - compositor 설정을 GPU와 CPU 둘로 줄이고 playback 설정을 없앤 결정.
* [재생 끊김은 경로별 계측으로 원인을 분리](2026-08-playback-stutter-is-measured-by-stage.md) - 공급과 표시와 A/V 지연을 따로 보고 구조 교체를 미룬 결정.
* [경계 stub은 실제 API 이름만 가진다](2026-08-seam-stubs-carry-only-real-api-names.md) - 무엇에나 답하는 Proxy stub이 없는 메서드 호출을 숨긴 뒤 정한 규칙.
* [preview 배치는 한 곳에서 계산하고 point 단위로 넘긴다](2026-08-one-geometry-in-points-for-the-monitor.md) - devicePixelRatio 왕복과 크기만 보는 ResizeObserver를 없애고 배치 계산을 한 곳에 모은 결정.
* [monitor는 패널을 채우고 source monitor는 에셋 비율로 맞춘다](2026-08-monitor-fills-the-panel.md) - stage 여백을 없애고 source monitor의 fit 기준을 에셋으로 바꾸고 두 monitor가 subgrid로 같은 행을 쓰게 한 결정.
* [계측 하네스는 자기 지연과 재시작 지연을 대상의 실패로 세지 않는다](2026-08-harness-does-not-count-its-own-delay.md) - sleep 오차와 seek 직후 재충전을 늦은 프레임에서 빼고 별도 지표로 분리한 결정.
* [preview와 render는 compositor 하나로 그린다](2026-12-one-compositor-for-preview-and-render.md) - 그리기는 compositor 한 곳, 디코드와 인코드는 ffmpeg subprocess에 둔 결정.
