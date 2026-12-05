# 0.2.0 (2026-12-05)

## 바뀐 것

akbun-edithtmlvideo가 canvas 장면 한 개를 내보내는 앱에서, akbun-explainer-figure 그림 샷 폴더를 슬라이드처럼 재생하고 편집하는 앱으로 바뀌었다.

- 샷 폴더(`fig/`)를 열면 `sNN.html`을 순서대로 실시간 재생한다. → 또는 Space는 다음 샷(처음 한 번은 지금 샷 시작), ←는 이전 샷, R은 다시 재생, K는 일시정지, F는 전체 화면이다. 샷 끝에서는 마지막 프레임에 멈춘다.
- 다음 샷을 뒤에서 미리 불러 두어 넘길 때 빈 화면이 없다.
- 타임라인에 샷, 내레이션 줄(`CUE`, `SAY`), 댓글 표시가 놓인다. 샷을 끌어 순서를 바꾸고, 오른쪽 끝을 끌어 길이(`LEN`)를 바꾸고, 줄을 끌어 `CUE`를 옮긴다.
- 샷 패널에서 줄마다 시작 초와 내레이션 문장을 고친다.
- Edit text로 그림의 글자를 골라 고친다.
- 고친 내용은 모두 그 샷 HTML에 다시 써진다. 순서는 `shots.json`에 남고 파일 이름은 바뀌지 않는다. 복제는 `s03b.html`, 삭제는 `.trash/`로 옮긴다.
- 댓글은 샷과 그 샷 안의 시각을 가진다.
- Export는 모든 샷을 차례로 mp4 하나로 굽고, `SAY`로 SRT를, mp4 한 클립짜리 FCPXML을 쓴다. 출력 이름은 `fig/`면 에피소드 폴더 이름이다.
- CLI와 MCP: `scene_info`가 `shots_info`로 바뀌어 샷 순서와 `len`, `cue`, `say`를 준다. `add_comment`와 `render_frame`은 `shot`을 받는다.

## 없어진 것

- `window.akbunScene` 장면 계약, canvas 캡처, `video.html`·`render.html`·`index.html` 진입 파일 찾기
- `examples/vllm-steps` (대신 `examples/shots`)

## 그대로인 것

- skill의 `render.sh`, `check.sh`는 `?f=` 한 프레임 모드로 그대로 돈다. 초를 빼면 샷의 `LEN`을 쓴다.
- 블록 위치를 끌어서 옮기는 편집은 아직 없다.
