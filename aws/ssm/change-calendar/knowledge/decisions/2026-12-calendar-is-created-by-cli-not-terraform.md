---
type: Decision
title: 캘린더 문서는 Terraform이 아니라 시나리오 2의 CLI로 만든다
description: 캘린더 등록이 학습 대상이고 이벤트 시각이 실행 시점에 따라 달라져서 Terraform은 이름으로 ARN만 조립한다
tags: [ssm, change-calendar, terraform]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-19T03:20:00Z }
---

# 캘린더 문서는 시나리오 2의 CLI로 만든다

## 결정

`peak-event-calendar`는 `aws ssm create-document`와 `update-document`로 만든다. Terraform은 `var.calendar_name`으로 ARN 문자열을 조립해 EventBridge rule과 IAM 정책에 쓴다. 캘린더가 없어도 `terraform apply`는 성공한다.

## 이유

- 캘린더를 정의하고 등록하는 방법이 이 핸즈온의 학습 대상이다. Terraform resource 안에 숨기면 `CreateDocument`와 iCalendar 본문을 볼 일이 없다.
- EventBridge 이벤트는 캘린더 이벤트를 시작 15분 이상 전에 등록해야 정상 전달된다. 실습용 이벤트는 "지금부터 20분 뒤"여야 하므로 본문이 실행 시점마다 달라지고, 이를 Terraform이 관리하면 매 apply가 diff를 만든다.
- 그 대가로 `terraform destroy` 전에 캘린더 문서를 직접 지워야 한다. [setup](../../docs/setup.md)의 정리 절차에 넣었다.
