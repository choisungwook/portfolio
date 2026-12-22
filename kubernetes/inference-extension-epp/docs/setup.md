# 0. 실습 환경 준비

실습에는 브라우저만 있으면 됩니다. 수치를 다시 계산하려면 Node.js 18 이상이 추가로 필요합니다. 클러스터, GPU, 인터넷 연결은 쓰지 않습니다.

## 시뮬레이션 열기

`viz/index.html`은 외부 라이브러리를 불러오지 않는 HTML 파일 하나라서 브라우저로 바로 엽니다. 시작 위치는 저장소 루트입니다.

```bash
cd kubernetes/inference-extension-epp
open viz/index.html
```

파일을 직접 열 수 없는 환경에서는 정적 서버를 띄우고 브라우저에서 `http://localhost:18090/viz/`에 접속합니다. 종료는 `Ctrl+C`입니다.

```bash
python3 -m http.server 18090
```

## 측정 스크립트 실행

`scripts/measure.mjs`는 `viz/index.html` 안의 시뮬레이션 모델을 그대로 읽어 Node.js에서 실행합니다. 설치할 패키지가 없습니다. 인자는 초당 요청 수이고, 생략하면 `0.6 0.9 1.2 1.4`를 씁니다.

```bash
node scripts/measure.mjs
```

출력 표가 나오면 준비가 끝났습니다. 표의 해석은 [2. 요청이 계속 들어올 때의 비교](./2-continuous-load.md)에 있습니다.
