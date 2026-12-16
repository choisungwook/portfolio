# 5. 클라이언트가 새 질문만 보내려면 LiteLLM이 대화를 저장해야 한다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | Responses API의 `previous_response_id` |
| 쓰는 도구 | LiteLLM `/v1/responses`, Postgres |
| 입력 | 1턴은 system prompt와 질문, 2턴부터는 질문만 |
| 작업 | 1. 새 질문만 보내는 8턴 대화 2. 저장 설정을 껐을 때의 동작 확인 |
| 달성할 것 | 줄어드는 구간과 줄지 않는 구간을 구분 |

## 상태를 클라이언트에서 게이트웨이로 옮긴다

질문에서 기대한 "새 요청만 보내기"에 가장 가까운 기능입니다. 클라이언트는 직전 응답의 ID와 새 질문만 보냅니다. LiteLLM은 Postgres의 spend log에서 앞 대화를 찾아 `messages`를 다시 조립합니다.

줄어드는 구간은 클라이언트와 LiteLLM 사이뿐입니다. Ollama처럼 상태가 없는 provider에는 조립한 전체 대화가 갑니다.

| 방식 | 대화를 저장하는 곳 | 클라이언트 본문 | provider 본문 |
|---|---|---|---|
| chat completions | 클라이언트 | 턴마다 증가 | 턴마다 증가 |
| LiteLLM Responses 세션 | LiteLLM의 Postgres | 일정 | 턴마다 증가 |
| 애플리케이션 세션 저장소 | 앱 서버의 Redis, MemoryDB, DynamoDB | 일정 | 턴마다 증가 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `previous_response_id` | 이어 갈 대화를 가리킨다 |
| `store_prompts_in_spend_logs` | 요청과 응답 원문을 Postgres에 남긴다 |
| LiteLLM | 원문을 읽어 chat completions 요청으로 바꾼다 |

## 흐름

2턴 이후 요청이 전체 대화로 복원되는 흐름입니다.

```mermaid
sequenceDiagram
  participant C as 클라이언트
  participant L as LiteLLM
  participant P as Postgres
  participant O as Ollama
  C->>L: 새 질문, previous_response_id
  L->>P: 같은 세션의 이전 턴 조회
  P-->>L: 질문과 답변 원문
  L->>O: messages 전체
  O-->>L: 답변
  L->>P: 이번 턴 저장
  L-->>C: 답변, 새 response ID
```

## 실습

### 1. 새 질문만 보내는 8턴 대화

```bash
LITELLM_CONFIG=exact docker compose up -d --wait litellm
python3 client/run.py responses
```

클라이언트는 매 턴 항목 하나, 700B 안팎을 보냅니다. Ollama가 받은 메시지는 2개에서 16개로 늘어납니다.

```text
t1 client msgs= 1  5964B | provider[a] msgs= 2 prompt=1080 cached=   6 eval=  4117ms
t2 client msgs= 1   707B | provider[a] msgs= 4 prompt=1172 cached=1149 eval=   155ms
t8 client msgs= 1   706B | provider[a] msgs=16 prompt=1548 cached=1521 eval=   220ms
```

8턴 합계로 클라이언트는 10,853B를 보냈고 Ollama는 60,713B를 받았습니다. chat completions로 보낸 같은 길이의 세션은 클라이언트가 59,532B를 보냈습니다.

`cached`가 높다는 점도 중요합니다. LiteLLM이 매번 같은 순서로 조립하므로 prefix cache는 그대로 동작합니다.

### 2. 원문 저장을 껐을 때

`config/base.yaml`의 `store_prompts_in_spend_logs`를 `false`로 바꾸고 다시 기동한 뒤 1번 명령을 반복합니다. 2턴부터 Ollama가 받는 메시지가 새 질문 1개뿐입니다. 확인한 뒤에는 값을 `true`로 되돌립니다.

```bash
LITELLM_CONFIG=exact docker compose up -d --force-recreate --wait litellm
```

요청은 HTTP 200으로 끝나고 오류도 없습니다. 모델이 앞 대화를 잊은 답을 할 뿐입니다. 저장을 켠 상태에서는 두 턴 사이에 LiteLLM을 재시작해도 대화가 복원됐습니다. 대화의 원본이 프로세스 메모리가 아니라 Postgres에 있다는 뜻입니다.

## 부록. 실무에서 얻는 것

- 모바일처럼 업로드가 비싼 클라이언트에는 이득이 있습니다. 모델 비용과 prompt 계산량을 줄이는 기능은 아닙니다.
- 대화 원문이 Postgres에 남습니다. 개인정보 보존 기간과 삭제 절차를 먼저 정해야 합니다.
- 저장 설정이 빠져도 요청이 성공하므로, 배포 검증에 "이름을 말하고 다음 턴에 되묻는" 두 턴짜리 확인을 넣습니다.

## 참고 문서

1. [LiteLLM Responses API](https://docs.litellm.ai/docs/response_api)
