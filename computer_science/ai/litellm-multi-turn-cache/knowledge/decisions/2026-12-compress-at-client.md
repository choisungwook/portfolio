---
type: Decision
title: context 압축은 클라이언트에서 tool 결과를 받은 직후 한 번만 한다
description: LiteLLM v1.110.2의 Headroom guardrail은 멀티턴에서 prompt cache를 깨뜨려 비용을 늘린다
tags: [headroom, litellm, prompt-cache, cost]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-16T10:00:00Z }
---

## 결정

멀티턴 세션의 압축은 클라이언트가 tool 결과를 history에 넣기 직전에 한 번 한다. LiteLLM guardrail은 요청별 opt-in으로만 두고 `default_on`을 켜지 않는다.

## 이유

- guardrail은 마지막 tool 교환을 보호한다. 같은 tool 결과가 이번 턴에는 원문, 다음 턴에는 압축본으로 나가므로 매 턴 그 지점부터 cache가 무효가 된다. Sonnet 4.6 6턴에서 token은 22% 줄었지만 비용은 92% 늘었다.
- LiteLLM의 `cache_control_injection_points`는 guardrail보다 늦게 적용되어 guardrail이 cache 지점을 알지 못한다. 클라이언트가 직접 단 `cache_control`은 보호하지만, 마지막 메시지에 달면 압축도 일어나지 않는다.
- 양쪽에 두어도 이 데이터에서는 클라이언트만 둔 것과 결과가 같았다.

## 다시 볼 조건

LiteLLM guardrail이 Headroom의 `session_id`나 `frozen_message_count`를 보내기 시작하면 다시 측정한다. Headroom 0.46.0의 세션 모드 자체는 4턴 동안 앞부분을 그대로 유지했다.
