---
type: Decision
title: DB VPC 이동 중 클라이언트 위치와 요청을 고정
description: 같은 앱이 새 주소에서 성공할 때까지 기존 연결과 새 연결을 비교한다.
tags: [aurora, vpc, observability]
generated: { by: agent:codex, at: "2026-11-27T21:05:00+09:00" }
---

## 결정

앱은 기본 VPC의 전용 subnet에 두고 대상 VPC까지의 peering과 SG를 먼저 만든다. 임시 SSH 접속이나 공용 DB 대신 SSM으로 앱을 실행한다. RDS의 관리 상태, 새 DNS 응답의 VPC 범주, 기존 세션 요청을 별도로 기록한다.

## 이유

DB 이동과 앱 위치 변경이 겹치면 연결 실패가 주소 변경 때문인지 누락된 네트워크 경로 때문인지 판단하기 어렵다. 앱을 한 곳에 두고 새 VPC에서 살아남은 기준 행을 읽으면 호출자가 겪은 실패와 실제 복구를 검증할 수 있다. 수치는 [실험 결과](../../docs/2-app-outage.md#실측-결과)에 남긴다.
