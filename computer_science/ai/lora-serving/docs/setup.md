# 0. 실습 환경 준비

장면 ①~④는 GPU와 네트워크 없이 브라우저에서 실행합니다. vLLM 서버는 4번 문서의 마지막 단계에만 필요하고 아래 별도 절에 있습니다. [`viz/index.html`](../viz/index.html)은 외부 라이브러리와 CDN을 쓰지 않는 단일 파일이고, 3D는 Canvas 2D에 직접 투영해 그립니다.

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

## vLLM 서버 준비 (미실습)

[4번 문서](./4-vllm-integration.md)의 3단계에만 필요합니다. GPU 환경에서 실행하지 않은 절차이고, 명령과 플래그는 [vLLM 공식 문서](https://docs.vllm.ai/en/latest/features/lora/)에서 확인했습니다.

### 1. adapter를 등록해 서버 기동

base 모델을 띄우면서 adapter 두 개를 이름과 경로로 등록합니다. `--max-lora-rank`는 서빙할 adapter 중 가장 큰 rank에 맞춥니다. slot 버퍼를 layer마다 `max_loras × max_lora_rank` 크기로 미리 잡기 때문에, 크게 줄수록 쓰지 않는 GPU 메모리가 늘어납니다. adapter의 rank가 이 값을 넘으면 불러올 때 `ValueError`가 납니다.

```bash
vllm serve <base 모델 ID> \
  --enable-lora \
  --lora-modules customer-a=<adapter A 경로> customer-b=<adapter B 경로> \
  --max-loras 2 \
  --max-cpu-loras 8 \
  --max-lora-rank 8
```

### 2. 실행 중인 서버에 adapter 추가 (선택)

서버를 재시작하지 않고 adapter를 추가하려면 환경 변수 `VLLM_ALLOW_RUNTIME_LORA_UPDATING=true`로 띄운 뒤 `/v1/load_lora_adapter`를 호출합니다. 공식 문서는 이 기능을 격리된 신뢰 환경 밖의 production에서 쓰지 말라고 경고합니다. 경로를 받는 endpoint라서 외부에 열려 있으면 임의 가중치를 올릴 수 있기 때문입니다.

```bash
curl -s -X POST http://localhost:8000/v1/load_lora_adapter \
  -H 'Content-Type: application/json' \
  -d '{"lora_name": "customer-c", "lora_path": "<adapter C 경로>"}'
```

## 정리

시뮬레이션만 열었다면 정리할 것이 없습니다. 2단계를 실행했다면 `node_modules/`를 지우고, `npx playwright uninstall`로 사용자 cache 디렉터리에 받은 Chromium을 지웁니다.
