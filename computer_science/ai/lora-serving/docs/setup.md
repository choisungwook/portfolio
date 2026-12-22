# 0. 실습 환경 준비

장면 ①~④는 GPU와 네트워크 없이 브라우저에서 실행합니다. [`viz/index.html`](../viz/index.html)은 외부 라이브러리와 CDN을 쓰지 않는 단일 파일이고, 3D는 Canvas 2D에 직접 투영해 그립니다.

## 환경

| 항목 | 값 |
| --- | --- |
| 브라우저 | 최근 버전의 Chrome, Safari, Firefox |
| 검증 스크립트 실행 | Node.js 22, Playwright (Chromium) |
| 문서의 수치를 얻은 환경 | Linux, Node.js v22.24.0, headless Chromium |

## 실습

시작 위치는 저장소 루트입니다.

### 1. 시뮬레이션 열기

`viz/index.html`을 브라우저로 직접 엽니다. 서버를 띄우지 않아도 동작합니다.

```bash
cd computer_science/ai/lora-serving
open viz/index.html        # Linux는 xdg-open viz/index.html
```

화면 위쪽에 탭 네 개(① 왜 필요한가, ② 어떻게 줄이나, ③ 서빙에서는, ④ vLLM에서는)가 보이면 준비가 끝났습니다. 캔버스를 드래그하면 시점이 회전합니다.

### 2. 문서의 수치 재현 (선택)

문서에 적힌 숫자는 [`scripts/verify.mjs`](../scripts/verify.mjs)가 headless Chromium으로 같은 페이지를 열어 얻은 값입니다. 직접 확인하려면 Playwright를 설치하고 스크립트를 실행합니다.

```bash
npm install --no-save playwright
npx playwright install chromium
node scripts/verify.mjs
```

스크립트는 외부 요청이 0건인지, 화면의 숫자가 수식과 같은지 검사한 뒤 60초 서빙 시뮬레이션 결과표를 출력하고 마지막 줄에 `OK`를 남깁니다. `--shots`를 붙이면 `imgs/`의 스크린샷을 다시 만듭니다.

## 정리

시뮬레이션만 열었다면 정리할 것이 없습니다. 2단계를 실행했다면 `node_modules/`를 지우고, `npx playwright uninstall`로 사용자 cache 디렉터리에 받은 Chromium을 지웁니다.
