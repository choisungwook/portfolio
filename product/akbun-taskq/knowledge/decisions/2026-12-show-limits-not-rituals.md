---
type: Decision
title: Prompts show the run's real limits and a problem-report path; they carry no verification rituals or mandatory delegation
description: Task runs see their turn and budget limits and start time, bots see the time and their per-turn limit, both report a broken environment, and the orchestrator delegates only work worth a task.
tags: [prompt, harness, bots, limits]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-11T00:00:00Z }
sources:
  - id: unhobbling
    resource: https://claude.dev/blog/unhobbling-agent-harnesses/
    title: Unhobbling agent harnesses (Anthropic, 2026-12-08)
---

## 결정

- task worker prompt는 `maxTurns`, `maxBudgetUsd`, 시작 시각을 적는다. 값은 SDK `Options`에 넘기는 것과 같은 값이다.
- bot turn prompt는 `Now:`로 시작하고, standing orders에 `bots.turnMaxTurns`를 적는다.
- 파일 없음, 동작하지 않는 credential, 오류 없이 실패하는 도구는 task면 `alerts`, bot이면 taskq에게 보고한다. 새 도구는 만들지 않았다.
- orchestrator는 bot 설명에 맞고 task로 뺄 만한 일만 넘긴다. 작은 일은 직접 한다.
- prompt에 "다시 확인하라" 같은 검증 지시, IMPORTANT·MUST 같은 강조, 사고 과정을 쓰게 하는 지시를 넣지 않는다.
- 남긴 것: security_review 후속 task, 세 번 실패하면 멈추는 규칙, 사용자 승인, SDK의 turn·금액 hard limit.

## 이유

- 한도를 모르는 모델은 끝낼 수 없는 작업을 시작하거나 여유가 있는데도 일찍 멈춘다[^unhobbling]. taskq는 한도를 SDK로만 걸고 모델에게는 알리지 않았다.
- `deliver_at`은 시각을 받는데 turn prompt에는 지금 시각이 없었다.
- 무인 실행은 환경 문제를 우회한 결과와 성공을 구분하기 어렵다. task 결과의 `alerts`는 이미 `worker_flag` alert로 이어지는 경로라 용도만 밝히면 됐다.
- 의무 위임은 비용만 늘리고 정확도를 올리지 못했다는 측정이 있다[^unhobbling]. task 하나는 받는 bot의 turn과 orchestrator의 보고 읽기를 쓴다.
- security_review는 끝난 결과를 한 번 보는 검사이고, 세 번 실패 규칙과 승인은 backstop이다. 글이 덜어 내라고 한 것은 중간 단계 리뷰와 너무 작은 한도이지 이런 것이 아니다.
- orchestrator 지시문은 `seedAgents`가 처음 한 번만 DB에 넣으므로, 이미 설치된 곳의 orchestrator는 완화된 위임 문구를 받지 못하고 기존 지시문을 그대로 쓴다.
- 글의 수치는 저자의 작은 벤치마크라 방향만 따랐다. taskq에는 prompt 변경을 비교할 eval이 없어 효과는 측정하지 않았다.
