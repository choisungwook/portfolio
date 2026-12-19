# Agent Guide

- SSM Change Calendar 핸즈온. 캘린더 정의와 등록, `Calendar State Change` 이벤트, Lambda·CodeBuild·SSM Automation 연동, EKS 사전 scaling과 Argo CD sync 정책별 동작을 다룬다.
- 공통 규칙: @../../../AGENTS.md
- 리전 ap-northeast-2. 캘린더 문서는 Terraform이 아니라 시나리오 2의 CLI로 만든다. Terraform은 이름으로 ARN만 조립한다.
- 캘린더 이벤트는 시작 15분 이상 전에 등록해야 EventBridge 이벤트가 정상 전달된다. 전환을 기다리지 않는 시험은 Lambda의 `forceState`를 쓴다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
