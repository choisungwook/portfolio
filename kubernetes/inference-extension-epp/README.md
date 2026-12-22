# (실습안함) EPP(Endpoint Picker)가 LLM 서빙에 필요한 이유: 3D 시뮬레이션으로 보는 동기와 원리

Kubernetes에서 vLLM 같은 모델 서버를 여러 Pod로 띄우면, 요청을 어느 Pod로 보낼지가 지연 시간을 좌우합니다. 이 핸즈온은 Envoy의 Round Robin과 Least Request가 LLM 요청에서 무엇을 놓치는지, EPP(Endpoint Picker)가 그 빈자리를 어떤 정보로 채우는지를 브라우저 시뮬레이션으로 확인합니다. 이어서 Gateway API의 `InferencePool`과 `HTTPRoute`로 EPP를 연결하는 방법을 정리합니다.

시뮬레이션은 HTML 파일 하나이고 외부 라이브러리와 API를 쓰지 않습니다. 문서의 수치는 이 시뮬레이션 모델이 계산한 값이며 실제 vLLM을 측정한 값이 아닙니다. 실제 클러스터에 EPP를 설치하는 실습은 범위에 넣지 않았습니다.

## 문서

`0 → 1 → 2 → 3` 순서로 읽습니다.

| 번호 | 문서 | 내용 |
| --- | --- | --- |
| 0 | [실습 환경 준비](./docs/setup.md) | 시뮬레이션 열기, 측정 스크립트 실행 조건 |
| 1 | [EPP가 필요한 이유](./docs/1-why-epp.md) | LLM 요청이 리버스 프록시의 가정을 깨는 지점, EPP가 보는 정보, 요청을 1건씩 보내 확인하는 실습 |
| 2 | [요청이 계속 들어올 때의 비교](./docs/2-continuous-load.md) | 같은 요청 흐름을 세 방식에 흘린 결과, 부하 구간별 차이, prefix 가중치의 Trade-off |
| 3 | [Gateway API에서 EPP 연결](./docs/3-gateway-api.md) | `InferencePool`, `HTTPRoute`, Endpoint Picker Protocol, 장애 시 동작, llm-d와의 관계 |

## 디렉터리

| 경로 | 내용 |
| --- | --- |
| `viz/index.html` | 3D interactive 시뮬레이션. 파일 하나로 동작 |
| `scripts/measure.mjs` | 화면과 같은 시뮬레이션 모델을 Node.js로 실행해 방식별 수치를 출력 |
| `imgs/` | 문서에 쓴 시뮬레이션 화면 |
