# 0.2.0 learning changelog

## 무엇이 문제였나

그림 샷은 `figure.js`가 `?f=<프레임>`에서 시각을 한 번 읽어 SVG를 그리는 정적 페이지였다. 그래서 움직이는 모습을 보려면 `render.sh`로 프레임마다 Chrome을 띄워 구워야 했고, 1초 분량에 10초쯤 걸렸다. akbun은 그림 위에 목소리를 녹음하고 싶었는데, 그러려면 굽기를 기다리지 않고 그림이 그 자리에서 움직여야 했다.

## 샷을 "시각을 받는 함수"로 바꿨다

핵심은 샷 코드를 맨 위에서 바로 그리는 스크립트에서 `FIG.shot(LEN, t => { ... })`로 등록하는 함수로 바꾼 것이다. 함수가 되면 figure.js가 언제 몇 번 부를지 정할 수 있다. `?f=N`이면 한 번 부르고 끝나니 `render.sh`와 `check.sh`가 손대지 않고 그대로 돌고, 없으면 requestAnimationFrame마다 `<g id="cam">`을 비우고 다시 부른다. `seg`, `pulse` 같은 시간 함수는 figure.js 안의 `t`를 읽으므로, 그 `t`를 `const`에서 `let`으로 바꾸고 다시 그리기 전에 갱신하는 것만으로 부품 코드는 하나도 고치지 않았다.

```mermaid
flowchart LR
  shot["FIG.shot(LEN, fn)"] --> q{URL}
  q -- "?f=N" --> once["frame(N/30) 한 번 + done()"] --> rs[render.sh / check.sh]
  q -- "?paused" --> wait["frame(0) 후 대기"] --> app[akbun-edithtmlvideo가 play/seek]
  q -- 없음 --> loop["requestAnimationFrame마다 frame(t)"] --> hold[LEN에서 마지막 프레임 유지]
```

한 프레임을 처음부터 다시 그리는 데 0.2ms쯤 들어서, 앱이 프레임마다 시각을 보내는 대신 샷이 자기 시계로 돈다. 예전 canvas 다리처럼 프레임마다 메시지를 보내면 메시지가 늦을 때마다 프레임이 빠진다. 앱은 `play`를 한 번 보내고 재생 막대만 자기 시계로 움직인다.

같은 함수가 두 모드를 다 그리니 실시간 화면과 구운 프레임이 같다. 확인은 `FIG.seek(N/30)` 뒤의 `<svg>` 마크업과 headless Chrome의 `--dump-dom "…?f=N"` 마크업을 비교해서 했고, 2026-12-05 에피소드 s03, s05, s08에서 바이트 단위로 같았다.

## 앱 구조: 파일은 백엔드, 글 고치기는 페이지

예전 구조(페이지 하나, Tauri와 node 백엔드 둘, 장면은 다른 origin의 iframe + 주입한 bridge)는 그대로 두고 안을 바꿨다. 백엔드가 하는 일을 "폴더 읽기, 정해진 이름의 파일 쓰기, `.trash/`로 옮기기, ffmpeg"로 줄이고, `CUE`·`LEN`·`SAY`를 읽고 고쳐 쓰는 일은 모두 `lib.js`에 뒀다. 그래야 Rust와 node에 같은 문자열 처리를 두 번 쓰지 않고, node 테스트 하나로 검증된다.

```mermaid
sequenceDiagram
  participant U as akbun
  participant P as 페이지 (app.js + lib.js)
  participant B as 백엔드
  participant S as 샷 iframe (bridge.js)
  U->>P: 타임라인에서 줄을 끈다
  P->>P: lib.moveCue, lib.setCue (글 고치기)
  P->>B: write_file(s03.html, 새 글)
  P->>S: 새로 불러 ?paused, 같은 시각으로 seek
```

화면 글자 고치기는 두 단계다. 클릭하면 bridge가 `FIG.trace`를 켜고 한 번 다시 그린다. trace가 켜지면 `txt()`가 `Error().stack`에서 자기를 부른 샷 HTML의 줄 번호를 찾아 `data-line`으로 붙인다. 페이지는 샷 글의 인라인 스크립트에서 문자열 리터럴을 훑어(주석 안 따옴표에 속지 않게 작은 스캐너로) 같은 글자를 찾고, 하나뿐이면 그것을, 여럿이면 그 줄에 있는 것을 바꾼다. 둘 다 아니면 바꾸지 않고 코드에서 고치라고 말한다.

## 샷을 끊김 없이 넘기기

iframe을 둘 두고 하나는 화면, 하나는 다음 샷을 `?paused`로 미리 불러 둔다. →를 누르면 이미 그려진 iframe으로 바꾸고 `play`만 보낸다. 넘기는 데 12ms쯤 걸렸다.

## 내보내기

canvas가 없어졌으니 bridge가 SVG를 직렬화해 이미지로 읽고, 페이지 배경색을 칠한 canvas에 그려 rgba를 돌려준다(SVG에는 배경 사각형이 없어서 배경을 먼저 칠해야 한다). render.sh 프레임과 비교한 평균 채널 차이는 0.002였다. 그다음은 예전과 같은 raw rgba → ffmpeg stdin 파이프다.

## 밟은 함정

- figure.js의 `const FIG`는 `window.FIG`가 아니다. 전역 렉시컬 바인딩이라 bridge에서 `typeof FIG`로 찾아야 한다. 처음에 `window.FIG`로 찾아 모든 샷이 "FIG.shot을 부르지 않는다"고 나왔다.
- server.mjs가 시작할 때 bridge.js를 한 번 읽어 두어서, bridge를 고쳐도 서버를 다시 띄우기 전까지 옛 코드가 주입됐다. 지금은 요청마다 읽는다.
