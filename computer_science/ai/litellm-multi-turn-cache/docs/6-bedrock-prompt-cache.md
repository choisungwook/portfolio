# 6. Bedrock은 cachePoint를 넣어야 입력 비용이 줄어든다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Bedrock prompt caching과 LiteLLM의 `cache_control_injection_points` |
| 쓰는 도구 | `global.anthropic.claude-sonnet-4-6`, CloudWatch |
| 입력 | 같은 8개 질문을 `cachePoint` 없이 한 번, 넣어서 한 번 |
| 작업 | 1. 두 세션 실행 2. CloudWatch와 대조 |
| 달성할 것 | 전체를 보내도 과금이 줄어드는 과정을 token 단위로 확인 |

이 시나리오는 실제 Bedrock을 16번 호출합니다. 측정한 비용은 약 $0.08입니다.

## 게이트웨이 설정만으로 캐시 지점을 넣는다

Ollama는 앞부분이 같으면 알아서 재사용합니다. Bedrock의 Claude는 요청에 "여기까지 캐시하라"는 표시인 `cachePoint`가 있어야 합니다. 클라이언트 코드를 모두 고치는 대신 LiteLLM이 대신 넣게 할 수 있습니다.

```yaml
cache_control_injection_points:
  - { location: message, role: system }   # 모든 세션이 공유할 수 있는 고정 부분
  - { location: message, index: -1 }      # 마지막 메시지. 다음 턴이 여기까지 재사용한다
```

두 번째 지점이 멀티턴의 핵심입니다. 이번 턴의 마지막 메시지까지 써 두면, 다음 턴은 거기까지 읽고 새로 붙은 부분만 씁니다.

| 항목 | 값 |
|---|---|
| 읽기 단가 | 입력의 0.1배 |
| 쓰기 단가 | 입력의 1.25배(TTL 5분) |
| 최소 길이 | Sonnet 4.6은 1,024 token. 모델마다 다르고 Haiku 4.5는 4,096 |
| 지점 개수 | 요청당 최대 4개 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| LiteLLM | `cachePoint`를 넣고 응답의 `usage`에 읽기와 쓰기 token을 옮겨 담는다 |
| Bedrock | 접두사를 저장하고 읽기와 쓰기를 따로 과금한다 |
| CloudWatch | 계정 쪽에서 본 token 수를 남긴다 |

## 흐름

2턴에서 읽기와 쓰기로 나뉘는 구간입니다.

```mermaid
flowchart LR
  subgraph T1["1턴: 1,462 token"]
    A1["system + 질문 1<br/>write 1,459"]
  end
  subgraph T2["2턴: 1,586 token"]
    A2["1턴과 같은 부분<br/>read 1,459"] --> B2["답변 1 + 질문 2<br/>write 124"]
  end
  T1 -->|"5분 안에 다음 턴"| T2
```

## 실습

### 1. cachePoint 유무 비교

```bash
docker compose -f compose.yaml -f compose.bedrock.yaml up -d --wait litellm
python3 client/run.py bedrock
```

`prompt`는 두 세션 모두 계속 늘어납니다. Bedrock도 매 턴 전체를 받습니다. 달라지는 것은 그 token의 과금 종류입니다.

```text
sonnet         t1 prompt=1460 read=   0 write=   0 cost=$0.005700
sonnet         t8 prompt=2295 read=   0 write=   0 cost=$0.008685
sonnet-cached  t1 prompt=1462 read=   0 write=1459 cost=$0.006995
sonnet-cached  t2 prompt=1586 read=1459 write= 124 cost=$0.002382
sonnet-cached  t8 prompt=2320 read=2169 write= 148 cost=$0.003015
```

| 8턴 합계 | `sonnet` | `sonnet-cached` | 차이 |
|---|---|---|---|
| 전체 입력 token | 14,991 | 15,061 | 비슷함 |
| 읽기 / 쓰기 / 일반 token | 0 / 0 / 14,991 | 12,720 / 2,317 / 24 | |
| 입력 비용 | $0.0450 | $0.0126 | 72% 감소 |
| 출력 포함 비용 | $0.0570 | $0.0249 | 56% 감소 |

1턴은 쓰기 단가 때문에 오히려 23% 비쌌고 2턴부터 역전됩니다. 응답 시간은 두 세션 모두 1.2~1.8초(첫 호출 제외)로 뚜렷한 차이가 없었습니다. 2,000 token 안팎에서는 출력 생성 시간이 대부분이라고 추정합니다.

![왼쪽은 턴별 cache read와 write token, 오른쪽은 cachePoint 유무에 따른 턴별 비용](../imgs/bedrock-prompt-cache.png)

### 2. CloudWatch와 대조

LiteLLM이 계산한 값이 AWS 쪽 기록과 같은지 확인합니다. 지표는 몇 분 늦게 나타납니다. macOS의 `date` 기준 명령입니다.

```bash
aws cloudwatch get-metric-statistics --region us-east-1 \
  --namespace AWS/Bedrock --metric-name CacheReadInputTokenCount \
  --dimensions Name=ModelId,Value=global.anthropic.claude-sonnet-4-6 \
  --start-time "$(date -u -v-30M +%Y-%m-%dT%H:%M:%SZ)" --end-time "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --period 60 --statistics Sum
```

`--metric-name`을 바꿔 조회한 값이 LiteLLM의 합계와 정확히 같았습니다.

| CloudWatch 지표 | CloudWatch | LiteLLM `usage` 합계 |
|---|---|---|
| `Invocations` | 16 | 16 |
| `InputTokenCount` | 15,015 | 14,991 + 24 |
| `CacheReadInputTokenCount` | 12,720 | 12,720 |
| `CacheWriteInputTokenCount` | 2,317 | 2,317 |
| `OutputTokenCount` | 1,620 | 800 + 820 |

`InputTokenCount`에는 읽기와 쓰기 token이 들어가지 않습니다. 이 지표만 보면 트래픽이 줄어든 것으로 오해할 수 있습니다.

## 부록. 실무에서 얻는 것

- 캐시가 조용히 안 걸리는 첫 번째 이유는 최소 길이 미달입니다. 오류 없이 `write=0`으로 나오므로 첫 턴의 쓰기 token을 확인합니다.
- 턴 사이가 TTL 5분보다 길면 매번 쓰기 단가를 냅니다. 사람이 천천히 답하는 상담이라면 TTL 1시간 옵션과 비교합니다.
- 요청이 다른 서버나 리전에서 처리되면 읽지 못하고 새로 씁니다. AWS 문서는 cross-region inference에서 부하가 높을 때 쓰기가 늘 수 있다고 설명합니다.
- AWS 문서에 따르면 캐시에서 읽은 token은 rate limit에서 차감되지 않습니다. 긴 대화에서는 비용만큼 큰 이점입니다.

## 참고 문서

1. [Amazon Bedrock prompt caching](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html)
2. 저장소의 다른 실습: [LiteLLM spend와 Bedrock 청구의 차이](../../litellm/scenarios/bedrock-cost/README.md)
