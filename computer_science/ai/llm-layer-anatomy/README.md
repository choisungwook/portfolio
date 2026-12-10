# LLM 레이어 구성과 MoE 핸즈온

MoE(Mixture of Experts)는 별도의 아키텍처가 아니라 Transformer block의 FFN sublayer를 구현하는 방식입니다. 이 핸즈온은 LLM을 구성하는 레이어의 명칭과 성능 영향을 정리한 뒤, Hugging Face에 공개된 모델의 `config.json`과 가중치 헤더에서 그 구성을 직접 확인하고, 작은 MoE 모델을 CPU에 올려 라우팅과 속도를 측정합니다.

## 실습 순서

| 단계 | 문서 | 다루는 내용 |
| --- | --- | --- |
| 1 | [기능 지도](docs/1-layer-map.md) | block, sublayer, module 용어와 레이어 카탈로그, MoE의 위치 |
| 준비 | [환경 준비](docs/setup.md) | uv 설치, 실행 위치, Hugging Face 토큰 |
| 2 | [config.json으로 레이어 구성 확인](docs/2-config-inspection.md) | 가중치 없이 dense와 MoE를 판별하고 제작사별 expert 구성을 비교합니다. |
| 3 | [가중치 헤더로 레이어별 parameter 확인](docs/3-weight-inspection.md) | safetensors 헤더만 읽어 레이어별 parameter 비중과 active parameter를 계산합니다. |
| 4 | [MoE layer의 라우팅 관측과 성능 영향 측정](docs/4-moe-routing-performance.md) | router가 고르는 expert를 기록하고 top-k에 따른 속도, 메모리, 출력을 비교합니다. |
| - | [문제 해결](docs/troubleshooting.md) | 익명 다운로드 한도 경고, 양자화 checkpoint의 parameter 집계 차이 |

## 코드 구성

| 경로 | 내용 |
| --- | --- |
| [scripts/inspect_config.py](scripts/inspect_config.py) | 여러 repo의 `config.json`에서 레이어 관련 키를 한 표로 출력 |
| [scripts/inspect_weights.py](scripts/inspect_weights.py) | safetensors 헤더를 레이어 종류별로 집계하고 MoE의 active parameter 계산 |
| [scripts/moe_runtime.py](scripts/moe_runtime.py) | Granite MoE 모델의 expert 선택 분포 기록과 top-k sweep |
| [knowledge/](knowledge/index.md) | 핸즈온 설계 의사결정 기록 |
