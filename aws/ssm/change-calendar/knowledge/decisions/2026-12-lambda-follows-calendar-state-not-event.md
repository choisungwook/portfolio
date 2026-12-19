---
type: Decision
title: Lambda는 이벤트 본문이 아니라 GetCalendarState 결과를 따르고 5분마다 다시 실행한다
description: Calendar State Change 이벤트가 best-effort라서 이벤트는 실행 계기로만 쓰고 상태는 조회해서 정한다
tags: [ssm, change-calendar, eventbridge, lambda]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-19T03:20:00Z }
sources:
  - id: change-calendar-doc
    resource: https://docs.aws.amazon.com/systems-manager/latest/userguide/systems-manager-change-calendar.html
    title: AWS Systems Manager Change Calendar
---

# Lambda는 이벤트 본문이 아니라 GetCalendarState 결과를 따른다

## 결정

`terraform/lambda/prescale.py`는 이벤트의 `detail.state`를 로그에만 남기고, `GetCalendarState`로 조회한 상태에 맞는 값을 patch한다. 같은 Lambda를 `change-calendar-reconcile` rule이 5분마다 실행한다. `forceState`는 시험용 override다.

## 이유

- 공식 문서는 이 이벤트를 best-effort로 전달하고 최대 15분의 scheduling tolerance가 있다고 밝힌다[^change-calendar-doc]. 네 번의 실측은 0~26초였지만 상한은 15분이다.
- 이벤트 본문을 믿으면 늦게 도착한 CLOSED 이벤트가 이미 OPEN으로 돌아간 캘린더에 scaled 값을 적용할 수 있다. 조회 결과를 따르면 이벤트 실행과 주기 실행의 결과가 같아진다.
- 주기 실행의 대가로 사람이 직접 바꾼 replica 수가 5분 안에 되돌아간다. 실험할 때는 reconcile rule을 끈다([시나리오 6](../../docs/6-argocd-sync-cases.md)).
- 사전 알림 기능이 없어서 lead time은 캘린더 이벤트의 시작 시각을 앞당겨 확보한다.
