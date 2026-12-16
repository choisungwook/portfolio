# Troubleshooting

## 똑같은 대화를 다시 보내도 3턴부터 HIT가 나지 않음

- **증상**: 1~2턴은 HIT인데 메시지가 6개인 3턴부터 MISS다. Valkey에도 키가 없다.
- **원인**: `cache_params.max_messages`의 기본값이 4다. 이보다 긴 요청은 조회도 저장도 하지 않는다.
- **해결**: 필요한 값을 설정에 명시한다. `null`이면 제한이 없다. [2번 문서](2-exact-cache.md)를 참고한다.

## HIT가 있는데 Grafana 패널이 0

- **증상**: spend log에는 HIT가 있지만 `increase(litellm_cache_hits_metric_total[1m])`가 0이다.
- **원인**: counter가 첫 HIT에서 이미 0보다 큰 값으로 나타나면 `increase()`는 그 값을 증가로 보지 않는다.
- **해결**: 요청이 적은 환경에서는 누적값을 그린다.

## `litellm_cache_misses_metric_total`이 없음

- **원인**: v1.110.2는 MISS의 `cache_hit`을 대부분 `None`으로 남기고, `None`이면 miss 지표를 올리지 않는다.
- **해결**: 전체 요청 수를 분모로 쓴다.

## Bedrock 호출이 403으로 실패

- **증상**: `... is not available for this account` 메시지가 온다.
- **원인**: 계정에 해당 모델의 사용 계약이 없다. IAM 권한 오류와 다르다.
- **해결**: `agreementAvailability`가 `AVAILABLE`인 모델을 쓴다.

```bash
aws bedrock get-foundation-model-availability --region us-east-1 --model-id anthropic.claude-sonnet-4-6
```

## semantic cache를 켠 직후 다음 턴이 20초 넘게 걸림

- **증상**: `max_messages: 2`라 임베딩이 필요 없는 2턴이 27초 걸렸다.
- **원인**: LiteLLM은 1턴의 답을 돌려준 뒤 백그라운드에서 저장용 임베딩을 한 번 더 만든다. 같은 Ollama가 CPU로 임베딩하는 동안 채팅 요청이 밀린다.
- **해결**: 임베딩 모델을 채팅 모델과 다른 서버에 둔다.

## Headroom 컨테이너가 `Refusing to bind '0.0.0.0'`로 종료

- **원인**: headroom-ai 0.46.0은 인증 없이 외부 주소에 바인딩하지 않는다. LiteLLM 문서의 예시는 0.27.0이라 이 설정이 없다.
- **해결**: Headroom에 `HEADROOM_PROXY_TOKEN`을, LiteLLM guardrail에 같은 값의 `api_key`를 넣는다.

## LiteLLM에서 Headroom의 `/v1/retrieve`가 404

- **증상**: `/v1/compress`는 성공하는데 원본 복원만 404다. 같은 hash를 Headroom 컨테이너 안에서 부르면 200이다.
- **원인**: 이 경로는 loopback 호출만 받는다. `HEADROOM_COMPRESS_ALLOW_REMOTE`는 `/v1/compress`에만 적용된다.
- **해결**: LiteLLM과 같은 network namespace에 sidecar로 두거나 `ccr_retrieval: false`로 끈다.
