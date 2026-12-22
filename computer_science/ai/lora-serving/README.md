# 서빙 관점의 LoRA: 동기, 원리, vLLM 연동 (3D 시뮬레이션)

고객마다 다르게 동작하는 LLM을 GPU를 고객 수만큼 늘리지 않고 서빙하려면 무엇이 필요한지를 LoRA로 설명하는 핸즈온입니다. 외부 라이브러리 없이 브라우저에서 도는 3D 시뮬레이션 하나로 동기, 원리, 요청이 계속 들어오는 서빙, vLLM 안에서의 결합 과정을 차례로 봅니다. vLLM 명령은 GPU 환경에서 실행하지 않았습니다.

## 실습 순서

| 단계 | 문서 | 다루는 내용 |
| --- | --- | --- |
| 1 | [기능 지도](docs/1-feature-map.md) | 문제에서 vLLM 연동까지의 순서와 장면 대응 |
| 준비 | [환경 준비](docs/setup.md) | 시뮬레이션 여는 방법, 수치 재현 스크립트 |
| 2 | [LoRA가 필요한 이유와 원리](docs/2-why-and-how-lora.md) | 고객 수만큼의 GPU 문제, `ΔW = B·A`, rank와 크기 |
| 3 | [요청이 계속 들어오는 서빙](docs/3-serving-simulation.md) | 전용 모델, merge, multi-LoRA의 60초 시뮬레이션 비교 |
| 4 | [vLLM 연동](docs/4-vllm-integration.md) | `--enable-lora`와 `model` 필드, slot과 scheduler의 동작 (명령은 미실습) |

## 코드 구성

| 경로 | 내용 |
| --- | --- |
| [viz/index.html](viz/index.html) | 장면 ①~④. 단일 파일, 외부 요청 0건 |
| [scripts/verify.mjs](scripts/verify.mjs) | headless Chromium으로 화면 숫자와 60초 결과를 검증하고 스크린샷 생성 |
| [knowledge/](knowledge/index.md) | 설계 의사결정 기록 |
