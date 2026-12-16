# 9. context 압축은 prompt cache를 깨지 않는 위치에 둔다

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | LLM 호출 전에 tool 결과를 줄이는 context 압축 |
| 쓰는 도구 | Headroom 0.46.0, LiteLLM v1.110.2의 `headroom` guardrail |
| 입력 | 주문 25건짜리 JSON을 다섯 번 조회하고 마지막에 첫 조회를 다시 묻는 6턴 대화 |
| 작업 | 1. 손실 여부 확인 2. 압축 위치별 비교 3. Bedrock 비용 비교 |
| 달성할 것 | 클라이언트, LiteLLM, 양쪽 중 어디에 둘지 token과 비용으로 판단 |

## 압축은 캐시와 다른 것을 줄인다

앞 시나리오의 캐시는 같은 내용을 다시 계산하지 않게 합니다. Headroom은 내용 자체를 짧게 만듭니다. tool 결과, 로그, 검색 결과가 주된 대상입니다. 상담 대화처럼 짧은 문장이 오가는 세션에는 줄일 것이 거의 없어서, 이 시나리오는 agent처럼 큰 JSON이 쌓이는 대화를 따로 만들었습니다.

두 기능은 충돌할 수 있습니다. prompt cache는 앞부분이 한 글자도 바뀌지 않아야 이어지는데, 압축은 글자를 바꾸는 일이기 때문입니다.

## 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| 무손실 압축 | 표현만 짧게 바꾼다 | JSON 배열 → 열 이름을 한 번만 쓰는 표 |
| 손실 압축 | 덜 중요해 보이는 내용을 뺀다 | 로그 400줄 → 7줄 |
| CCR | Headroom이 원본을 보관하고, 모델이 `headroom_retrieve` 도구로 되찾는다 | `hash=67ce...` 표식 |
| guardrail | LiteLLM이 provider 호출 전후에 실행하는 hook | `mode: pre_call` |

## 놓을 수 있는 위치

| 위치 | 방법 | 얻는 것 | 잃는 것 |
|---|---|---|---|
| 클라이언트 | `compress()` 라이브러리, 로컬 `headroom proxy`, `/v1/compress` 호출 | 언제 무엇을 압축할지 직접 정한다 | 앱마다 넣고 버전을 맞춘다 |
| LiteLLM | `guardrail: headroom` | 앱을 고치지 않고 key 단위로 켠다. 절감량이 spend log에 남는다 | 압축 시점을 정하지 못한다 |
| 양쪽 | 둘 다 | 압축하지 않는 앱도 LiteLLM이 받아 준다 | 운영 대상이 늘고 prompt cache 위험은 그대로다 |

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `client/compress.py` | 같은 대화를 압축 위치만 바꿔 보낸다 |
| Headroom | `/v1/compress`로 메시지를 받아 짧게 바꿔 돌려준다 |
| LiteLLM guardrail | provider로 보내기 전에 Headroom을 부르고 메시지를 교체한다 |
| tap | 압축 뒤 provider가 받은 원문과 재사용된 token을 기록한다 |

## 흐름

LiteLLM guardrail이 같은 tool 결과를 턴마다 다르게 보내는 구간입니다.

```mermaid
sequenceDiagram
  participant C as 클라이언트
  participant L as LiteLLM guardrail
  participant P as provider
  C->>L: 1턴: system, 질문 1, 결과 1
  L->>P: 결과 1은 원문 (마지막 tool 교환이라 보호)
  Note over P: 결과 1 원문까지 캐시
  C->>L: 2턴: 앞부분 + 답 1, 질문 2, 결과 2
  L->>P: 결과 1은 압축본, 결과 2는 원문
  Note over P: 결과 1부터 달라져 그 뒤를 다시 계산
```

guardrail은 모델이 방금 요청한 결과를 온전히 보여 주려고 마지막 tool 교환을 압축하지 않습니다. 다음 턴에는 그 결과가 과거가 되어 압축 대상이 됩니다. 한 번의 호출만 보면 합리적이지만, 멀티턴에서는 매 턴 앞부분이 바뀝니다.

## 실습

### 1. 데이터 형태에 따른 손실 여부 확인

저장소 루트에서 시작합니다. 먼저 모델 없이 Headroom만 불러 무엇이 사라지는지 봅니다.

```bash
cd computer_science/ai/litellm-multi-turn-cache
docker compose -f compose.yaml -f compose.headroom.yaml up -d --build --wait
python3 client/compress.py probe
```

```text
json 400행 기본: 15935 -> 7554 token, 남은 행 400, hash []
log 400줄 기본: 8704 -> 196 token, 남은 행 7, hash []
log 400줄 {'mode': 'ccr'}: 8704 -> 225 token, 남은 행 7, hash ['67ce76628da794a14a5e8d7a']
session_id 4턴: 앞 턴이 보낸 부분이 그대로인가 True
```

JSON은 모든 행이 남았고 로그는 `ERROR` 주변 7줄만 남았습니다. 절감률이 높은 쪽이 손실도 큽니다. 기본 모드에서는 원본을 찾을 hash도 남지 않으므로, 로그에서 평범한 줄을 다시 물으면 모델은 답할 근거가 없습니다.

### 2. 압축 위치별 token과 계산 시간 비교

여섯 조건으로 같은 대화를 보냅니다. `client-each`는 매 턴 history 전체를 압축하고, `client-once`는 새 tool 결과만 history에 넣기 직전에 한 번 압축합니다.

```bash
python3 client/compress.py
```

| 조건 | prompt token 합계 | 새로 계산한 token | prompt 계산 시간 |
|---|---|---|---|
| `none` | 34,100 | 7,925 | 46.3초 |
| `client-each` | 23,992 | 5,394 | 28.9초 |
| `client-once` | 23,980 | 5,392 | 29.5초 |
| `gateway` | 26,510 | **11,854** | **63.6초** |
| `gateway-no-ccr` | 26,492 | 11,851 | 67.4초 |
| `both` | 23,956 | 5,389 | 33.3초 |

`gateway`는 prompt token이 22% 줄었는데 새로 계산한 token은 50% 늘었습니다. 2턴의 `cached`를 보면 이유가 나옵니다. `none`은 1턴 전체인 2,500 token가량을 재사용했지만 `gateway`는 첫 tool 결과 앞까지인 1,240 token가량만 재사용했습니다.

`both`는 `client-once`와 token이 같습니다. 이미 줄어든 표를 LiteLLM 쪽 Headroom이 더 줄이지 않았기 때문입니다.

`gateway`와 `gateway-no-ccr`도 차이가 없습니다. 이 JSON은 무손실로 압축되어 복원용 hash가 없고, `headroom_retrieve` 도구도 요청에 붙지 않았습니다. 도구가 붙는 손실 압축에서의 영향은 측정하지 않았습니다.

`client-each`가 잘 나온 것은 이 데이터의 압축 결과가 매번 같았기 때문입니다. 대신 history가 길어질수록 압축 시간이 29ms에서 166ms로 늘었습니다. `client-once`는 16~20ms였습니다.

정답 여부로는 조건을 비교하지 않습니다. 1.5B 모델이라 조건마다 6턴 중 1~2턴은 틀렸고, 압축하지 않은 `none`도 마지막 턴을 틀렸습니다. 물어본 값 자체는 모든 조건에서 provider까지 도달했습니다.

### 3. Bedrock에서 비용으로 확인

6번 시나리오의 `sonnet-cached`로 네 조건을 보냅니다. Sonnet 4.6을 24번 호출하며 측정한 비용은 약 $0.16입니다.

```bash
docker compose -f compose.yaml -f compose.headroom.yaml -f compose.bedrock.yaml up -d --wait litellm
python3 client/compress.py bedrock
```

| 조건 | prompt token | cache read | 6턴 비용 | `none` 대비 |
|---|---|---|---|---|
| `none` | 34,189 | 26,610 | $0.0378 | |
| `client-once` | 24,203 | 19,120 | $0.0262 | 31% 감소 |
| `gateway` | 26,716 | 8,445 | $0.0725 | **92% 증가** |
| `both` | 24,197 | 19,115 | $0.0262 | 31% 감소 |

`gateway`는 2~6턴 모두 1,689 token만 읽었습니다. system prompt에 둔 첫 번째 캐시 지점까지입니다. 나머지는 매 턴 입력 단가의 1.25배인 쓰기로 청구됐습니다. 0.1배로 읽을 수 있던 token을 조금 줄이려다 1.25배로 다시 쓴 셈입니다.

## LiteLLM에 둘 때 확인할 설정

| 항목 | v1.110.2에서 확인한 동작 | 선택 |
|---|---|---|
| `default_on` | 기본 꺼짐 | 끈 채로 두고 필요한 key나 요청에만 `guardrails`를 적는다 |
| `unreachable_fallback` | 기본 `fail_closed`. 코드상 Headroom이 죽으면 LLM 호출도 502 | `fail_open`. 다만 연결을 5초 기다린 뒤 원문을 보냈다 |
| `ccr_retrieval` | 기본 켜짐. 복원 API는 loopback만 받아 별도 컨테이너에서는 404 | sidecar로 두거나 끈다 |
| `cache_control` | 클라이언트가 단 지점까지는 압축하지 않는다 | 마지막 메시지에 달면 압축이 전혀 일어나지 않는다 |
| `cache_control_injection_points` | guardrail보다 늦게 적용되어 보호받지 못한다 | guardrail과 함께 쓰지 않는다 |

Headroom에는 이 문제를 푸는 `session_id`가 있습니다. 1번 실습에서 네 턴 동안 앞부분이 유지됐습니다. LiteLLM guardrail은 이 값을 보내지 않습니다. 관련 issue는 닫혔지만, v1.110.2 소스에서 확인되는 변경은 `cache_control`까지 보호하는 것입니다.

## 부록. 실무에서 얻는 것

- 멀티턴 agent라면 클라이언트에서 tool 결과를 받은 직후 한 번 압축합니다. 한 번 보낸 메시지를 다시 바꾸지 않는다는 원칙은 4번 시나리오와 같습니다.
- LiteLLM 압축은 prompt cache가 걸리지 않는 호출에 어울립니다. 문서 하나를 요약하는 단발 호출이나 캐시를 지원하지 않는 모델이 예입니다. 이 용도는 따로 측정하지 않았습니다.
- 양쪽에 두는 구성은 앱마다 압축 여부가 다를 때의 과도기로 봅니다. 압축하는 앱의 key에서는 guardrail을 끕니다.
- 절감률 대신 cache read token과 청구액을 봅니다. spend log의 `tokens_saved`는 `gateway`에서도 양수라서 이 값만 보면 성공으로 보입니다.
- 손실 압축을 켜기 전에 실제 tool 결과로 1번 실습을 해 봅니다. 감사 로그처럼 빠진 줄이 문제가 되는 데이터는 제외합니다.
- Headroom은 익명 사용량 전송이 기본으로 켜져 있습니다. 이 실습은 `HEADROOM_OFFLINE=1`로 껐습니다. 이 설정은 일반 문장용 ML 압축 모델의 다운로드도 막으므로, 일반 문장 압축은 측정하지 않았습니다.

## 참고 문서

1. [LiteLLM: Prompt Compression (Headroom)](https://docs.litellm.ai/docs/proxy/headroom)
2. [Headroom: LiteLLM 연동](https://github.com/headroomlabs-ai/headroom/blob/main/docs/content/docs/litellm.mdx)
3. [Headroom: Proxy 설정](https://docs.headroomlabs.ai/docs/proxy)
4. [BerriAI/litellm#39519: guardrail이 prompt caching을 깨뜨린다는 보고](https://github.com/BerriAI/litellm/issues/39519)
