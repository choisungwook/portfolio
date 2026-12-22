# vLLM prefix cache 원리와 3D 시뮬레이션

vLLM의 prefix cache가 KV block을 어떻게 공유하고 지우는지를 vLLM 0.35.0 소스 기준으로 정리하고, 요청이 계속 들어오는 상태를 외부 API 없이 browser에서 도는 3D 시뮬레이션으로 해석합니다. GPU와 모델은 쓰지 않습니다. 시뮬레이션의 block bookkeeping은 실제 vLLM `KVCacheManager`와 block id 단위로 대조했고, 지연 시간은 실측이 아니라 scheduler step 단위의 상대값입니다.

## 문서

| 번호 | 문서 | 내용 |
|---|---|---|
| - | [setup](docs/setup.md) | 필요한 도구, 화면 실행, vLLM 대조 환경 설치 |
| 1 | [prefix cache 원리](docs/1-prefix-cache-principle.md) | block hash chain, hit 판정, free queue와 eviction 순서, 요청 3개로 chain 분기 확인 |
| 2 | [연속 유입 시뮬레이션](docs/2-continuous-arrival-simulation.md) | 3D 화면 읽기, cache on/off 비교, multi-turn·동적 prefix·다중 tenant·`cache_salt`·block size 해석, vLLM 대조 |

## 코드

| 경로 | 내용 |
|---|---|
| [sim/index.html](sim/index.html) | 3D 인터랙티브 시뮬레이션 화면 |
| [sim/engine.js](sim/engine.js) | block pool과 scheduler 모델 |
| [sim/run-scenarios.js](sim/run-scenarios.js) | 문서의 비교표를 출력하는 스크립트 |
| [verify/](verify/) | 실제 vLLM `KVCacheManager`와의 대조 |
