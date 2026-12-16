# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

* [provider가 받은 요청은 tap으로 확인한다](2026-12-provider-tap.md) - LiteLLM이 전달한 내용과 prefix cache 재사용량을 LiteLLM 밖에서 측정한다.
* [Bedrock은 Sonnet 4.6, 캐시 저장소는 로컬 Valkey](2026-12-aws-scope.md) - 실제 AWS로 측정한 범위와 만들지 않은 리소스의 이유.
* [context 압축은 클라이언트에서 한 번만 한다](2026-12-compress-at-client.md) - LiteLLM guardrail이 prompt cache를 깨뜨린 측정 결과와 다시 볼 조건.
