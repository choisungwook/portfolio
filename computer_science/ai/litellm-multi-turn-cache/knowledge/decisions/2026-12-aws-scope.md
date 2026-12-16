---
type: Decision
title: Bedrock은 Sonnet 4.6으로 호출하고 ElastiCache와 MemoryDB는 만들지 않는다
description: prompt cache는 실제 Bedrock으로 측정하고 캐시 저장소는 로컬 Valkey로 대신한다
tags: [bedrock, memorydb, elasticache, cost]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-16T09:00:00Z }
---

## 결정

Bedrock prompt caching은 `global.anthropic.claude-sonnet-4-6`으로 실측한다. ElastiCache와 MemoryDB는 문서로만 비교하고, LiteLLM의 `valkey-semantic` 동작은 `valkey-bundle:8.1`로 확인한다.

## 이유

- prompt cache는 provider 내부 동작이라 로컬로 대신할 수 없다. 반대로 응답 캐시는 저장소가 바뀌어도 LiteLLM의 키 생성과 HIT 판정이 같다.
- 먼저 고른 Haiku 5.5는 측정 계정에 사용 계약이 없어 403이었다. Haiku 4.5는 캐시 최소 길이가 4,096 token이라 1,500 token 안팎의 이 대화에서는 캐시가 걸리지 않는다. Sonnet 4.6은 1,024 token부터 캐시된다.
- MemoryDB는 시간 단위로 과금되고, LiteLLM 문서에 `valkey-semantic` 지원 대상으로 나오지 않는다. 연결이 되는지는 확인하지 않았다.
