# 2. Exact cache는 새 턴을 줄이지 못한다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | LiteLLM exact cache의 HIT 조건 |
| 쓰는 도구 | `config/exact.yaml`, `config/exact-unlimited.yaml`, Valkey |
| 입력 | 8턴 대화 한 번과 똑같은 요청 8개 재전송 |
| 작업 | 1. 기본 설정으로 실행 2. 메시지 수 제한을 풀고 실행 |
| 달성할 것 | 새 턴이 MISS인 이유와 긴 대화가 저장되지 않는 이유 확인 |

## 캐시 키에 messages 전체가 들어간다

LiteLLM의 `Cache.get_cache_key()`는 `model`, `messages`, `temperature` 같은 요청 파라미터를 이어 붙여 해시합니다. 대화가 한 턴 늘면 `messages`가 달라지고 키도 달라집니다. 앞부분이 같은지는 비교하지 않습니다.

여기에 조건이 하나 더 있습니다. v1.106.0부터 `cache_params.max_messages`의 기본값은 4입니다. 메시지가 4개를 넘는 요청은 **조회도 저장도 하지 않습니다.** system prompt가 있는 대화라면 3턴부터 캐시 대상이 아닙니다.

| 방식 | 같은 요청 | 새 턴 | 쓸 만한 곳 |
|---|---|---|---|
| exact cache | HIT | MISS | 재시도, 배치 재실행, 같은 첫 질문 |
| 애플리케이션 캐시 | 키를 직접 정한다 | 키를 직접 정한다 | 답이 문맥과 무관한 조회 API |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `client/run.py` | history를 쌓아 매 턴 전체를 보낸다 |
| LiteLLM | 키를 만들고 Valkey를 조회한다 |
| tap | LiteLLM이 Ollama에 실제로 보낸 본문을 기록한다 |

## 흐름

`max_messages` 제한을 푼 설정에서 3턴 요청이 MISS일 때와 완전히 같은 요청이 다시 왔을 때의 흐름입니다.

```mermaid
sequenceDiagram
  participant C as 클라이언트
  participant L as LiteLLM
  participant V as Valkey
  participant O as Ollama
  C->>L: messages 6개
  L->>V: GET hash(messages 6개 전체)
  V-->>L: 없음
  L->>O: messages 6개 전체
  O-->>L: 답변
  L->>V: SET hash, 답변
  L-->>C: 답변
  C->>L: 똑같은 messages 6개
  L->>V: GET 같은 hash
  V-->>L: 답변
  L-->>C: 답변 (Ollama 호출 없음)
```

## 실습

### 1. 기본 설정으로 새 대화와 재전송 비교

대화를 한 번 진행한 뒤 똑같은 요청 8개를 다시 보냅니다.

```bash
LITELLM_CONFIG=exact docker compose up -d --wait litellm
python3 client/run.py exact exact-default
```

`client msgs`는 클라이언트가 보낸 메시지 수, `provider msgs`는 Ollama가 받은 메시지 수입니다. 일부 열과 4~7턴은 생략했습니다.

```text
first    t1 client msgs= 2 | provider[a] msgs= 2 prompt=1081 cached=   6 |   5306ms
first    t2 client msgs= 4 | provider[a] msgs= 4 prompt=1144 cached=1121 |    812ms
first    t3 client msgs= 6 | provider[a] msgs= 6 prompt=1184 cached=1166 |    882ms
first    t8 client msgs=16 | provider[a] msgs=16 prompt=1504 cached=1477 |    767ms
replay   t1 client msgs= 2 | provider 호출 없음 (LiteLLM cache HIT) |      8ms
replay   t2 client msgs= 4 | provider 호출 없음 (LiteLLM cache HIT) |      7ms
replay   t3 client msgs= 6 | provider[a] msgs= 6 prompt=1184 cached=1183 |    774ms
replay   t8 client msgs=16 | provider[a] msgs=16 prompt=1504 cached=1472 |    845ms
```

두 가지를 봅니다. `first`의 모든 턴에서 양쪽 메시지 수가 같습니다. LiteLLM이 history를 덜어 내지 않았습니다. 그리고 `replay`는 똑같은 요청인데 3턴부터 MISS입니다. 메시지가 6개라 `max_messages` 기본값 4를 넘었기 때문입니다.

`cached`는 Ollama의 prefix cache가 재사용한 token입니다. LiteLLM 캐시와 무관하며 [4번 문서](4-prefix-cache.md)에서 다룹니다.

### 2. 메시지 수 제한을 풀고 재전송 비교

`max_messages: null`만 추가한 [exact-unlimited.yaml](../config/exact-unlimited.yaml)로 같은 시나리오를 실행합니다.

```bash
LITELLM_CONFIG=exact-unlimited docker compose up -d --wait litellm
python3 client/run.py exact exact-unlimited
```

재전송 8건이 모두 HIT가 됩니다. `first`의 8건은 여전히 모두 MISS입니다.

```text
first    t8 client msgs=16 | provider[a] msgs=16 prompt=1508 cached=1481 |    790ms
replay   t3 client msgs= 6 | provider 호출 없음 (LiteLLM cache HIT) |      8ms
replay   t8 client msgs=16 | provider 호출 없음 (LiteLLM cache HIT) |      8ms
```

## 부록. 실무에서 얻는 것

- 제한을 풀면 새 턴이 빨라지는 것이 아니라 다시 쓰일 일이 드문 답변이 쌓입니다. 긴 대화의 재시도가 잦다고 확인했을 때만 풉니다.
- LiteLLM을 v1.106.0 이전에서 올린 뒤 HIT가 줄었다면 `max_messages`를 먼저 의심합니다.
- 이 설정은 기동 로그에 드러나지 않습니다. 긴 대화의 캐시가 필요하면 값을 설정 파일에 명시합니다.

## 참고 문서

1. [LiteLLM v1.106.0 release notes](https://docs.litellm.ai/release_notes/v1.106.0/v1-106-0)
2. [LiteLLM Caching](https://docs.litellm.ai/docs/proxy/caching)
