# 실습 환경 준비

로컬 시나리오에는 Docker와 Python 3.10 이상이 필요합니다. 클라이언트는 호스트에서 실행하며 표준 라이브러리만 씁니다. 모델은 채팅용 `qwen2.5:1.5b`와 임베딩용 `embeddinggemma`를 컨테이너 안에서 CPU로 실행합니다. Docker에 메모리 8GB 이상을 할당합니다. 측정은 CPU 6개, 메모리 15.6GiB를 할당한 Docker Desktop에서 했습니다.

## 기동

저장소 루트에서 workspace로 이동해 전체 스택을 올립니다. 첫 실행은 이미지와 모델을 받느라 몇 분 걸립니다.

```bash
cd computer_science/ai/litellm-multi-turn-cache
docker compose up -d --wait
```

| 주소 | 용도 |
|---|---|
| `localhost:4030` | LiteLLM Proxy. key는 `sk-local` |
| `localhost:11501/records`, `localhost:11502/records` | Ollama a와 b가 실제로 받은 요청 |
| `localhost:3005/d/multi-turn-cache` | Grafana 대시보드 |
| `localhost:9095` | Prometheus |

## 설정 교체

시나리오마다 LiteLLM 설정이 다릅니다. `LITELLM_CONFIG`에 `config/` 아래 파일 이름을 확장자 없이 넣으면 LiteLLM 컨테이너만 교체됩니다. 생략하면 `exact`입니다.

```bash
LITELLM_CONFIG=exact-unlimited docker compose up -d --wait litellm
```

## Bedrock 연결

6번 시나리오와 9번 시나리오의 3번 실습에만 필요합니다. `compose.bedrock.yaml`은 `~/.aws`를 읽기 전용으로 마운트하고 `default` 프로파일을 씁니다. 다른 프로파일을 쓰려면 `AWS_PROFILE`을 지정합니다. 프로파일에는 `bedrock:InvokeModel` 권한이, 계정에는 Claude Sonnet 4.6 사용 계약이 있어야 합니다.

```bash
docker compose -f compose.yaml -f compose.bedrock.yaml up -d --wait litellm
```

## Headroom 연결

9번 시나리오에만 필요합니다. `compose.headroom.yaml`은 압축 서비스를 더하고 Ollama의 context를 16,384 token으로 늘립니다. 앞 시나리오로 돌아갈 때는 이 파일을 빼고 다시 올립니다.

```bash
docker compose -f compose.yaml -f compose.headroom.yaml up -d --build --wait
```

## 정리

컨테이너와 내려받은 모델, 캐시, 로그를 모두 지웁니다.

```bash
docker compose -f compose.yaml -f compose.headroom.yaml down -v
```
