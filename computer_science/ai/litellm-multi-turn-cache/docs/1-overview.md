# 1. 멀티턴 대화에서 캐시는 레이어마다 다른 것을 저장한다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 멀티턴 요청의 전달 경로와 레이어별 캐시 구분 |
| 쓰는 도구 | LiteLLM v1.110.2, Ollama 0.40.19, Valkey 8.1, Amazon Bedrock |
| 입력 | 서점 상담 정책(약 1,050 token)을 system prompt로 둔 8턴 대화 |
| 작업 | 2~6번 시나리오를 순서대로 실행 |
| 달성할 것 | 각 캐시가 무엇을 저장하고 무엇을 줄이는지 구분 |

## LiteLLM은 MISS면 전부 보내고 HIT면 아무것도 보내지 않는다

chat completions API는 상태가 없습니다. 클라이언트는 매 턴 이전 질문과 답변을 모두 담아 보냅니다. 여기서 "LiteLLM이 앞부분을 캐시에서 찾고 새 질문만 provider로 보내면 되지 않나"라는 질문이 나옵니다.

LiteLLM은 그렇게 동작하지 않습니다. LiteLLM의 응답 캐시는 **요청 하나에 대한 완성된 답변**을 저장합니다. 앞 대화를 계산한 중간 상태는 저장하지 않습니다. 새 질문만 보내면 provider는 앞 대화를 모르는 채 답하게 되므로, 새 답이 필요한 순간에는 전체를 보낼 수밖에 없습니다.

앞부분을 재사용하는 캐시는 따로 있습니다. 모델 서버가 attention의 key와 value(KV cache)를 들고 있다가 앞부분이 같은 요청의 계산을 건너뛰는 **prompt cache**입니다. 요청 본문은 전체가 가지만 계산과 과금이 줄어듭니다.

## 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| 응답 캐시 | 요청에 대한 답변 문자열을 저장한다 | LiteLLM `cache_params` |
| exact cache | 요청 전체의 해시가 같을 때만 HIT | `type: redis` |
| semantic cache | 요청 임베딩이 가까우면 HIT | `type: valkey-semantic` |
| prompt cache, prefix cache | 앞부분이 같은 prompt의 KV를 재사용한다 | Ollama KV cache, Bedrock `cachePoint` |
| session affinity | 한 세션을 같은 배포로 보낸다 | `optional_pre_call_checks: ["session_affinity"]` |

## 레이어별 캐시 지도

멀티턴 요청이 지나가는 순서대로 저장소와 재사용 단위를 표시한 흐름입니다.

```mermaid
flowchart LR
  C["클라이언트<br/>history 전체 전송"] -->|"messages 전체"| L{"LiteLLM<br/>응답 캐시 조회"}
  L -->|"HIT: 저장된 답변 반환"| C
  L <-->|"답변 조회와 저장"| V[("Valkey<br/>요청 해시 또는 임베딩 → 답변")]
  L -->|"MISS: messages 전체"| R["Router<br/>배포 선택"]
  R --> A["모델 서버 a<br/>자기 KV cache"]
  R --> B["모델 서버 b<br/>자기 KV cache"]
  L <-->|"previous_response_id"| P[("Postgres<br/>대화 원문")]
```

| 레이어 | 저장하는 것 | 줄이는 것 | 새 턴에 효과가 있는가 | 문서 |
|---|---|---|---|---|
| LiteLLM exact cache | 답변 | provider 호출 | 없음. 같은 요청을 다시 보낼 때만 | [2](2-exact-cache.md) |
| LiteLLM semantic cache | 답변과 임베딩 | provider 호출 | 있지만 오답이 나간다 | [3](3-semantic-cache.md) |
| 모델 서버 prefix cache | KV | prompt 계산 시간 | 있음 | [4](4-prefix-cache.md) |
| LiteLLM Responses 세션 | 대화 원문 | 클라이언트가 보내는 본문 | 있음. provider로 가는 양은 그대로 | [5](5-responses-session.md) |
| Bedrock prompt cache | KV | 입력 과금 | 있음 | [6](6-bedrock-prompt-cache.md) |

## 측정 결과 한눈에 보기

| 구성 | 2~8턴에서 provider가 받은 메시지 | 관측한 효과 |
|---|---|---|
| exact cache, 새 대화 | 4 → 16개 | 새 턴 HIT 0건 |
| exact cache, 같은 대화 재전송 | 제한 해제 시 0개 | 8건 모두 HIT, 7~13ms |
| semantic cache, 제한 해제 | 0개 | 7건 모두 첫 턴의 답을 반환. **모두 다른 질문의 답** |
| Ollama prefix cache | 4 → 16개 | 2~8턴 prompt 계산 합계 1,252ms. 앞부분이 바뀌면 36,623ms |
| Responses 세션 | 4 → 16개 | 클라이언트 본문 59,532B → 10,853B |
| Bedrock `cachePoint` | 전체 | 입력 비용 $0.0450 → $0.0126 |

본문 자체를 줄이는 context 압축은 캐시와 다른 기능이라 [9번 문서](9-context-compression.md)에서 따로 다룹니다.

로컬 모델의 시간은 하드웨어마다 다릅니다. 같은 환경 안에서의 비율로 읽습니다.

## 부록. 실무에서 얻는 것

"LiteLLM에 캐시를 켰다"는 말만으로는 멀티턴 비용이 줄었다고 볼 수 없습니다. 응답 캐시와 prompt cache는 이름만 비슷하고 저장하는 것이 다릅니다. 대화형 서비스와 agent라면 prompt cache를 먼저 보고, 응답 캐시는 같은 요청이 실제로 반복되는 경로에만 켜는 편이 낫다고 판단합니다.
