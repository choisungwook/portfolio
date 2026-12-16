# 7. 캐시는 레이어마다 다른 지표로 본다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 멀티턴 캐시의 레이어별 관측 |
| 쓰는 도구 | Prometheus, Grafana, LiteLLM `/metrics`, tap, CloudWatch |
| 입력 | 2~6번 시나리오의 트래픽 |
| 작업 | 1. 대시보드 확인 2. 요청 하나의 전달 내용 확인 3. spend log 대조 |
| 달성할 것 | "HIT율" 하나로 묶으면 안 되는 이유와 빠지는 지표 확인 |

## HIT율이라는 이름으로 묶으면 원인을 찾을 수 없다

응답 캐시 HIT는 provider 호출이 없어진 것이고, prompt cache HIT는 호출은 했지만 계산이 줄어든 것입니다. 좋아지는 값도 고칠 곳도 다르므로 따로 봅니다.

| 레이어 | 봐야 할 값 | 출처 |
|---|---|---|
| 클라이언트 | 턴별 본문 크기, 지연 | `client/run.py` 출력 |
| LiteLLM 응답 캐시 | HIT 수 / 전체 요청 수 | `litellm_cache_hits_metric_total`, `litellm_proxy_total_requests_metric_total` |
| LiteLLM semantic cache | 유사도, HIT된 질문과 답의 쌍 | 응답 헤더 `x-litellm-semantic-similarity`, 표본 검사 |
| 모델 서버 | 재사용 token / 받은 token, prompt 계산 시간 | `tap_cached_tokens_total`, `tap_prompt_eval_ms_total` |
| Bedrock | 읽기와 쓰기 token | `litellm_provider_cache_*_input_tokens_metric_total`, CloudWatch |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| [tap](../tap/tap.py) | 본문을 바꾸지 않고 중계하며 메시지 수와 Ollama의 계산 지표를 남긴다 |
| Prometheus | LiteLLM과 tap을 5초마다 수집한다 |
| Grafana | 여섯 패널로 레이어를 나란히 보여 준다 |

tap을 따로 둔 이유는 LiteLLM이 Ollama의 `prompt_eval_cached_count`를 응답과 지표에 옮기지 않기 때문입니다. tap이 없으면 prefix cache가 동작하는지 LiteLLM에서는 알 수 없습니다.

## 흐름

지표가 모이는 경로입니다.

```mermaid
flowchart LR
  C["client/run.py"] --> L["LiteLLM"] --> T["tap a, b"] --> O["Ollama a, b"]
  L --> B["Bedrock"]
  L -.->|"/metrics/"| P["Prometheus"]
  T -.->|"/metrics"| P
  P --> G["Grafana"]
  B -.-> W["CloudWatch"]
  L -.->|"요청별 기록"| D[("Postgres spend log")]
```

## 실습

### 1. 대시보드에서 시나리오 구분

`http://localhost:3005/d/multi-turn-cache`를 엽니다. 아래는 exact cache(17:19), history 구성 비교(17:21), 기본 라우팅(17:23), Bedrock(17:24)을 차례로 실행한 화면입니다.

![여섯 패널로 구성한 Grafana 대시보드](../imgs/grafana-dashboard.png)

- **받은 prompt token과 재사용한 token**: 17:21부터 두 선이 벌어집니다. `timestamp-first` 세션이 재사용을 하지 못한 구간입니다.
- **요청당 prompt 계산 시간**: 같은 시점에 4초까지 올라갑니다.
- **전체 요청과 HIT**: 전체 64건 가운데 HIT는 재전송 8건뿐입니다.
- **배포별 prefix 재사용률**: 17:23부터 b가 나타나고 두 배포 모두 첫 요청에서 재사용률이 낮습니다.

### 2. provider가 받은 요청 확인

집계 지표로 "전체를 보냈다"를 증명하기는 어렵습니다. tap의 기록에서 최근 요청의 역할 순서를 확인합니다.

```bash
curl -s localhost:11501/records | python3 -c "import json,sys; [print(r['messages'], r['roles'][-3:], r['last_user']) for r in [x for x in json.load(sys.stdin) if x['path']=='/api/chat'][-3:]]"
```

### 3. spend log에서 HIT 집계

Postgres에는 요청마다 한 행이 남습니다.

```bash
docker compose exec postgres psql -U litellm -c 'select cache_hit, count(*) from "LiteLLM_SpendLogs" group by 1'
```

이 실습에서 HIT는 `True`였지만 MISS는 대부분 `None`이었습니다. LiteLLM v1.110.2는 이 값이 `None`이면 miss 지표도 올리지 않습니다. `litellm_cache_misses_metric_total`은 시계열 자체가 생기지 않았습니다. `hits / (hits + misses)`로 계산하면 HIT율이 항상 100%가 되므로 분모는 전체 요청 수로 잡습니다.

## 부록. 실무에서 얻는 것

- Prometheus counter는 첫 HIT가 났을 때 처음 나타납니다. `increase()`는 나타난 순간의 값을 세지 못해 요청이 적은 환경에서 0으로 보입니다. 이 대시보드가 HIT와 Bedrock token을 누적값으로 그리는 이유입니다.
- 세션 ID를 Prometheus label로 넣지 않습니다. 시계열이 세션 수만큼 늘어납니다. 세션 단위 분석은 spend log의 `session_id`로 합니다.
- 알람은 HIT율보다 "턴이 쌓인 세션의 재사용 token 비율이 떨어졌다"에 겁니다. system prompt 배포나 라우팅 변경이 캐시를 깨뜨린 순간이 드러납니다.

## 참고 문서

1. [LiteLLM Prometheus metrics](https://docs.litellm.ai/docs/proxy/prometheus)
