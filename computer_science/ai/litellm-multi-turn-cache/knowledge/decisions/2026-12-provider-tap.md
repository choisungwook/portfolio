---
type: Decision
title: provider가 받은 요청은 LiteLLM이 아니라 tap으로 확인한다
description: LiteLLM과 Ollama 사이에 기록용 중계 서버를 두어 전달된 메시지 수와 prefix cache 재사용량을 측정한다
tags: [litellm, ollama, observability]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-16T09:00:00Z }
---

## 결정

LiteLLM과 Ollama 사이에 표준 라이브러리로 만든 중계 서버(`tap/tap.py`)를 배포마다 하나씩 둔다. 문서의 "provider가 받은 메시지 수"와 `cached` 값은 모두 tap의 기록이다.

## 이유

- 이 핸즈온의 질문은 "LiteLLM이 provider에 무엇을 보내는가"다. LiteLLM의 로그로 답하면 확인 대상이 자기 자신을 증명하는 셈이다.
- Ollama 0.40.19는 `prompt_eval_cached_count`를 돌려주지만 LiteLLM v1.110.2는 이 값을 응답과 지표에 옮기지 않는다.
- Langfuse 같은 추적 도구는 LiteLLM이 기록한 내용을 받으므로 같은 한계가 있고 컨테이너만 늘어난다.
