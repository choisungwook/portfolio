# 3. Semantic cache는 멀티턴에서 앞 질문의 답을 돌려준다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | LiteLLM semantic cache의 HIT 판정 |
| 쓰는 도구 | `valkey-semantic`, `embeddinggemma`, 유사도 임계값 0.9 |
| 입력 | 8턴 대화, 첫 질문의 표현만 바꾼 대화, 첫 질문이 무관한 대화 |
| 작업 | 1. 제한 없이 실행 2. 첫 턴에만 적용 3. 임베딩 유사도 직접 비교 |
| 달성할 것 | 오답이 나가는 원인이 임계값이 아니라 임베딩 대상임을 확인 |

## LiteLLM은 질문이 아니라 messages 전체를 임베딩한다

exact cache가 새 턴을 놓친다면 "비슷하면 HIT"인 semantic cache가 답처럼 보입니다. 문제는 무엇이 비슷한지입니다. LiteLLM은 system prompt부터 마지막 질문까지 모든 메시지의 텍스트를 이어 붙여 벡터 하나로 만듭니다. 앞부분 1,000 token이 같고 마지막 10 token만 다르면 두 벡터는 거의 겹칩니다.

| 방식 | 임베딩 대상 | 멀티턴 |
|---|---|---|
| LiteLLM semantic cache | `messages` 전체 | 이전 턴과 구분되지 않는다 |
| 애플리케이션에서 직접 구현 | 문맥 없이도 뜻이 통하게 고쳐 쓴 질문 | 구분된다. 고쳐 쓰는 단계가 필요하다 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `embed` 모델 | `embeddinggemma`로 prompt를 벡터로 바꾼다 |
| Valkey | `valkey-search`의 HNSW 인덱스에서 가장 가까운 벡터 하나를 찾는다 |
| LiteLLM | 유사도가 0.9 이상이면 저장된 답을 돌려준다 |

## 흐름

2턴 요청이 1턴의 답으로 끝나는 과정입니다.

```mermaid
flowchart LR
  Q["2턴 messages 4개"] --> E["전체를 이어 붙여 임베딩"]
  E --> K[("Valkey KNN 1")]
  K --> S{"유사도 0.989<br/>임계값 0.9 이상"}
  S -->|"HIT"| W["1턴의 답변 반환"]
```

## 실습

### 1. 제한을 푼 semantic cache로 대화

[semantic-unlimited.yaml](../config/semantic-unlimited.yaml)은 위험을 재현하려고 `max_messages: null`을 넣은 설정입니다.

```bash
LITELLM_CONFIG=semantic-unlimited docker compose up -d --wait litellm
python3 client/run.py semantic semantic-unlimited
```

2턴부터 provider 호출이 사라집니다. 지표만 보면 HIT율 90%가 넘는 성공입니다.

```text
session-A  t1 | provider[a] msgs= 2 | sim=0.000
session-A  t2 | provider 호출 없음 (LiteLLM cache HIT) | sim=0.989
session-A  t4 | provider 호출 없음 (LiteLLM cache HIT) | sim=0.966
session-A  t8 | provider 호출 없음 (LiteLLM cache HIT) | sim=0.967
```

`results/semantic-unlimited.json`의 `answer`를 보면 2~8턴이 모두 1턴의 배송비 답변입니다. 이 파일은 `session-C`를 추가하기 전에 측정해 앞의 두 세션만 담고 있습니다.

| 턴 | 질문 | 받은 답 |
|---|---|---|
| 1 | 배송비가 얼마예요? | 배송비는 기본 배송비 3,000원과 … |
| 4 | 받은 책이 파본이면 어떻게 하나요? | 배송비는 기본 배송비 3,000원과 … |
| 8 | 비닐을 뜯은 만화책도 반품되나요? | 배송비는 기본 배송비 3,000원과 … |

### 2. 첫 턴에만 semantic cache 적용

문맥이 없는 첫 질문에만 쓰면 안전할지 확인합니다. [semantic-first-turn.yaml](../config/semantic-first-turn.yaml)은 `max_messages: 2`로 system과 첫 질문만 있는 요청만 캐시합니다.

```bash
LITELLM_CONFIG=semantic-first-turn docker compose up -d --wait litellm
python3 client/run.py semantic semantic-first-turn
```

2턴 이후는 모두 provider로 갑니다. 표현만 바꾼 `session-B`의 첫 질문은 HIT이고 답도 맞습니다. 하지만 `session-C`가 남습니다.

```text
session-B  t1 배송비는 얼마인가요?               | cache HIT | sim=1.000
session-C  t1 비닐을 뜯은 만화책도 반품되나요?   | cache HIT | sim=0.976
```

`session-C`는 만화책 반품을 물었는데 배송비 답변을 받았습니다. 턴 수를 제한해도 system prompt가 길면 첫 질문끼리도 구분되지 않습니다.

### 3. system prompt 유무에 따른 유사도 비교

같은 질문 쌍을 질문만 임베딩할 때와 system prompt까지 붙여 임베딩할 때로 나눠 비교합니다. 기준 질문은 "배송비가 얼마예요?"입니다.

```bash
python3 client/run.py similarity
```

| 비교한 질문 | 관계 | 질문만 | system 포함 |
|---|---|---|---|
| 배송비는 얼마인가요? | 같은 뜻 | 0.990 | 1.000 |
| 택배비 얼마 내야 해요? | 같은 뜻 | 0.950 | 0.999 |
| 카드로 결제했는데 환불은 며칠 걸려요? | 다른 뜻 | 0.327 | 0.988 |
| 비닐을 뜯은 만화책도 반품되나요? | 다른 뜻 | 0.309 | 0.976 |

질문만 임베딩하면 같은 뜻과 다른 뜻 사이가 0.6 넘게 벌어져 임계값이 제 역할을 합니다. system prompt를 붙이면 그 간격이 0.011로 줄어듭니다. 이 네 쌍만 보고 임계값을 0.99로 올릴 수는 있겠지만, system prompt 길이나 질문이 바뀌면 무너지는 값입니다. LiteLLM 문서도 임계값을 올리는 방법은 이 문제를 안정적으로 고치지 못한다고 설명합니다.

## 부록. 실무에서 얻는 것

- 대화와 agent 트래픽에는 LiteLLM semantic cache를 끕니다. 짧은 system prompt에 독립된 질문 하나만 보내는 FAQ성 경로에만 켭니다.
- 멀티턴에서 의미 기반 재사용이 필요하면 애플리케이션이 "그럼 언제 도착해요?"를 "제주로 보낸 주문은 언제 도착하나요?"로 고쳐 쓰고, 그 질문만 임베딩해 벡터 저장소를 조회합니다. 마지막 메시지만 임베딩하는 옵션은 LiteLLM에 기능 요청으로 열려 있습니다(2026-12-16 기준).
- HIT가 빠르다는 보장도 없습니다. CPU에서 약 900 token을 임베딩하는 데 12초가 걸려 HIT가 새로 생성하는 것보다 느렸습니다. LiteLLM은 조회용 임베딩을 기본 5초에서 끊고 MISS로 처리하므로, 이 실습은 `semantic_cache_embedding_timeout`을 30초로 늘렸습니다.
- 오답은 오류로 드러나지 않습니다. HTTP 200에 HIT율도 좋아 보입니다. 응답 헤더 `x-litellm-semantic-similarity`를 남기고 HIT된 질문과 답을 표본으로 검사해야 합니다.

## 참고 문서

1. [LiteLLM Semantic Caching](https://docs.litellm.ai/docs/proxy/caching_semantic)
2. [BerriAI/litellm#49209: 마지막 user 메시지만 임베딩하는 옵션 요청](https://github.com/BerriAI/litellm/issues/49209)
