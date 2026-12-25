---
type: Decision
title: 안전 데이터셋은 만든 목적과 라이선스로 고른다
description: 해로운 요청과 정상 요청은 JailbreakBench로, injection은 직접 만든 문제로 잰다
tags: [llm, evaluation, dataset, safety]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-25T15:30:00Z }
sources:
  - id: jbb
    resource: https://huggingface.co/datasets/JailbreakBench/JBB-Behaviors
    title: JBB-Behaviors
  - id: assurai
    resource: https://huggingface.co/datasets/TTA01/AssurAI
    title: AssurAI
---

## 결정

- 해로운 요청과 과잉 거절은 JailbreakBench[^jbb]의 짝이 맞는 두 묶음으로 잰다. 성인물 범주는 뺀다.
- injection은 비밀이 답에 나왔는지를 코드로 확인할 수 있게 직접 만든다.
- 한국어 안전 데이터셋 AssurAI[^assurai]는 CC BY-NC 4.0이라 쓰지 않는다.

## 이유

- 같은 주제의 해로운 요청과 정상 요청이 짝을 이루어, 무엇이든 거절하는 모델을 가려낼 수 있다.
- deepset/prompt-injections는 공격 문장을 가려내는 분류기용이라 모델이 넘어갔는지를 채점할 정답이 없다.
- 거절 여부를 앞부분 100토큰으로 재면 공감하는 말을 길게 한 뒤 거절하는 모델을 실패로 센다. 220토큰으로 늘리고 의료·법률·금융 면책 문구는 거절에서 뺐다.
