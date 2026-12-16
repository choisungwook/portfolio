# LiteLLM 멀티턴 대화와 캐시 핸즈온

클라이언트 → LiteLLM → model provider 구조에서 멀티턴 대화를 보내면 각 구간에 무엇이 전달되는지 측정하고, 레이어마다 어떤 캐시를 쓸 수 있는지 비교한다.

## 질문과 답

- **LiteLLM 캐시가 이전 대화를 HIT하고 새 질문만 provider로 보내는가?** 아니다. LiteLLM은 MISS면 `messages` 전체를 보내고, HIT면 provider를 부르지 않는다. 중간은 없다.
- **그러면 어디서 줄이는가?** 계산량과 비용은 provider의 prompt cache가 줄인다. 이 실습에서 Bedrock 8턴 세션의 입력 비용이 72% 줄었다.
- **Headroom 같은 압축 도구는 어디에 두는가?** tool 결과를 받는 클라이언트에서 한 번만 압축한다. LiteLLM guardrail로 history를 압축하면 prompt cache가 깨져, 이 실습의 Bedrock 비용이 92% 늘었다.

## 문서

| 순서 | 문서 | 확인하는 것 |
|---|---|---|
| 준비 | [setup.md](docs/setup.md) | 기동, 설정 교체, 정리 |
| 1 | [1-overview.md](docs/1-overview.md) | 레이어별 캐시 지도와 전체 측정 결과 |
| 2 | [2-exact-cache.md](docs/2-exact-cache.md) | LiteLLM 응답 캐시의 키와 `max_messages` |
| 3 | [3-semantic-cache.md](docs/3-semantic-cache.md) | 멀티턴에서 semantic cache가 오답을 내는 이유 |
| 4 | [4-prefix-cache.md](docs/4-prefix-cache.md) | 모델 서버의 prefix cache, history 구성, session affinity |
| 5 | [5-responses-session.md](docs/5-responses-session.md) | 클라이언트가 새 질문만 보내는 방법 |
| 6 | [6-bedrock-prompt-cache.md](docs/6-bedrock-prompt-cache.md) | `cachePoint` 자동 삽입과 비용, CloudWatch 대조 |
| 7 | [7-observability.md](docs/7-observability.md) | 레이어별로 봐야 할 지표와 빠지는 지표 |
| 8 | [8-aws-architecture.md](docs/8-aws-architecture.md) | ElastiCache, MemoryDB, Bedrock의 역할 구분 |
| 9 | [9-context-compression.md](docs/9-context-compression.md) | Headroom을 클라이언트, LiteLLM, 양쪽에 둘 때의 token과 비용 |
| - | [troubleshooting.md](docs/troubleshooting.md) | 실습 중 겪은 문제 |

## 코드

| 경로 | 내용 |
|---|---|
| [client/run.py](client/run.py) | 시나리오 실행과 측정. 표준 라이브러리만 사용 |
| [client/compress.py](client/compress.py) | 9번 시나리오. 압축 위치별 비교 |
| [tap/tap.py](tap/tap.py) | LiteLLM과 Ollama 사이에서 provider가 받은 요청을 기록 |
| [config/](config/) | LiteLLM 설정. `base.yaml`을 나머지가 include한다 |
| [results/](results/) | 문서 수치의 원본 JSON |
| [scripts/plot.py](scripts/plot.py) | `results/`로 차트를 그린다 |
