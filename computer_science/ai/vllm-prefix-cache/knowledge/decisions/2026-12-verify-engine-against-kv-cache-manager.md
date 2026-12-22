---
type: Decision
title: 시뮬레이션 engine은 실제 vLLM KVCacheManager에 연산을 재생해 대조한다
description: GPU 없이도 block 단위 정확성을 확인하려고 engine의 연산 기록을 vLLM 0.35.0 KVCacheManager에 재생해 hit token 수와 block id를 비교한다.
tags: [vllm, prefix-cache, verification]
generated: { by: claude-code, at: 2026-12-22T02:00:00Z }
sources:
  - id: compare
    resource: ../../verify/compare_vllm.py
    title: 대조 harness
---

## 결정

`sim/engine.js`가 수행한 연산(add, alloc, append, free, reset)을 JSON으로 내보내고, `verify/compare_vllm.py`가 같은 순서로 vLLM `KVCacheManager`를 호출해 hit token 수와 요청의 block id 목록을 비교한다.[^compare] vLLM은 CPU용 torch로 설치하고 `KVCacheManager`만 직접 만든다.

## 이유

- 소스를 읽고 옮긴 모델은 반납 순서나 중복 hash 처리 같은 세부에서 틀리기 쉽고, 틀려도 화면은 그럴듯하게 움직인다. block id가 일치하려면 free queue 순서까지 같아야 하므로 이 비교가 그런 차이를 잡는다.
- `KVCacheManager`는 GPU tensor를 만지지 않는 bookkeeping 코드라 모델과 GPU 없이 구동된다.
- vLLM `Scheduler` 전체를 구동하는 방법은 고르지 않았다. model config와 executor가 필요해 GPU 없는 환경에서 준비 비용이 컸다. 그래서 스케줄 순서와 preemption 시점은 engine이 정한 것을 재생하며, 이 부분은 대조 범위 밖이다.

## 구현하며 확인한 사실

- vLLM은 0번 block을 null block으로 떼어 둔다. engine의 block id를 1부터 시작하고 `num_blocks`를 하나 더 주면 id가 맞는다.
- 0.35.0의 기본 block size는 64다. 예전 문서의 16을 그대로 쓰면 block 경계 설명이 실제와 어긋난다.
- hash 등록은 요청 종료 시점이 아니라 `allocate_slots` 끝이다.

[^compare]: `Replayer.alloc`이 조회와 할당을 한 번에 대조한다.
