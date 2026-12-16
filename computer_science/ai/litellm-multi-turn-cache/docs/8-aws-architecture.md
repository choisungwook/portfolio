# 8. MemoryDB는 prompt cache를 대신하지 못한다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 실습 구성 요소를 AWS 서비스에 대응 |
| 쓰는 도구 | 2~6번 측정 결과와 AWS 문서 |
| 입력 | "MemoryDB를 붙이면 멀티턴 비용이 줄어드는가"라는 질문 |
| 작업 | 1. 저장 대상으로 서비스 구분 2. 적용 순서 결정 |
| 달성할 것 | 레이어별로 무엇을 바꿔야 하는지 판단 |

이 문서는 설계 판단입니다. ElastiCache와 MemoryDB 클러스터는 만들지 않았고, LiteLLM과의 연결도 로컬 Valkey로만 확인했습니다.

## 저장하는 것이 다르면 대신할 수 없다

MemoryDB에 저장할 수 있는 것은 답변, 임베딩, 대화 원문입니다. Claude의 KV cache는 Bedrock 안에 있고 꺼내 올 수 없습니다. MemoryDB를 붙여도 provider로 가는 token은 줄지 않으며, 입력 비용을 줄이는 것은 `cachePoint`입니다.

| 필요한 것 | 로컬 실습 | AWS | 멀티턴에서의 역할 |
|---|---|---|---|
| KV 재사용 | Ollama | Bedrock prompt caching | 입력 비용 감소. **가장 먼저 적용** |
| 답변 재사용 | Valkey exact cache | ElastiCache for Valkey | 재시도와 반복 요청 |
| 대화 원문 | Postgres | RDS, Aurora, 또는 앱이 쓰는 DynamoDB, MemoryDB | 클라이언트 본문 감소, 이어 하기 |
| 의미 기반 조회 | `valkey-search` | ElastiCache for Valkey 또는 MemoryDB vector search | FAQ 답변 재사용, 장기 기억 검색 |
| Router 상태 공유 | 프로세스 메모리 | ElastiCache for Valkey | LiteLLM 여러 대의 session affinity |

## ElastiCache와 MemoryDB의 선택 기준

| 기준 | ElastiCache for Valkey | MemoryDB |
|---|---|---|
| 어울리는 데이터 | 잃어도 다시 만드는 캐시 | 잃으면 안 되는 대화 상태와 기억 |
| vector search | LiteLLM 문서 기준 node-based Valkey 8.2 이상. Serverless 미지원 | 클러스터를 만들 때만 켤 수 있고 shard 하나로 제한 |
| LiteLLM `valkey-semantic` | 문서가 지원 대상으로 명시. 단일 shard만 | 문서에 언급 없음. 연결 전 검증 필요 |

응답 캐시는 사라져도 다시 만들면 되므로 ElastiCache가 자연스럽습니다. MemoryDB는 애플리케이션이 대화 원문이나 사용자 기억의 원본을 맡길 때 검토합니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| 클라이언트 | history를 뒤에만 추가하고 세션 ID를 보낸다 |
| LiteLLM | `cachePoint` 삽입, 세션 고정, exact cache 조회 |
| ElastiCache | exact cache와 Router 상태 |
| Bedrock | prompt cache |

## 흐름

실습 결과를 반영한 구성입니다. 점선은 필요할 때만 더하는 부분입니다.

```mermaid
flowchart LR
  C["클라이언트<br/>append-only history<br/>세션 ID"] --> L["LiteLLM 여러 대<br/>cachePoint 삽입<br/>session affinity"]
  L <--> E[("ElastiCache for Valkey<br/>exact cache, Router 상태")]
  L --> B["Bedrock Claude<br/>prompt cache"]
  L --> S["직접 운영하는 vLLM, Ollama<br/>prefix cache"]
  C -.-> M[("MemoryDB<br/>대화 원문, 질문 임베딩")]
  L --> O["Prometheus, CloudWatch"]
```

## 적용 순서

1. 클라이언트의 history 구성을 확인합니다. 앞부분에 매번 바뀌는 값이 있으면 아래 단계가 모두 효과를 잃습니다.
2. LiteLLM에 `cache_control_injection_points`를 넣고 첫 턴의 쓰기 token과 둘째 턴의 읽기 token을 확인합니다.
3. 모델 서버를 직접 운영하면 session affinity를 켭니다. Bedrock 하나만 쓰면 배포 사이를 옮겨 다닐 일이 없습니다.
4. 같은 요청이 반복되는 경로를 spend log에서 찾은 뒤 exact cache를 켭니다.
5. 대화가 길어져 context 한도나 비용이 문제가 되면 요약을 넣습니다. 요약하는 턴마다 prompt cache를 새로 씁니다.
6. semantic cache는 독립된 단일 질문 경로에만 검토합니다.

## 부록. 실무에서 얻는 것

캐시 저장소를 고르는 논의가 "Redis냐 MemoryDB냐"로 시작하면 가장 큰 비용을 놓치기 쉽습니다. 이 실습의 8턴 세션에서 입력 비용을 72% 줄인 것은 저장소 추가가 아니라 설정 세 줄이었습니다. 저장소는 그다음 문제입니다.

## 참고 문서

1. [MemoryDB vector search limits](https://docs.aws.amazon.com/memorydb/latest/devguide/vector-search-limits.html)
2. [MemoryDB vector search overview](https://docs.aws.amazon.com/memorydb/latest/devguide/vector-search-overview.html)
3. [ElastiCache vector search 발표](https://aws.amazon.com/blogs/database/announcing-vector-search-for-amazon-elasticache/)
4. [LiteLLM Semantic Caching](https://docs.litellm.ai/docs/proxy/caching_semantic)
