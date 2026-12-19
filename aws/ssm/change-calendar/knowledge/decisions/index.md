# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

* [Lambda는 이벤트 본문이 아니라 GetCalendarState 결과를 따른다](2026-12-lambda-follows-calendar-state-not-event.md) - 이벤트가 best-effort라 상태는 조회로 정하고 5분마다 다시 실행한다.
* [Argo CD Application의 source는 공개 Helm chart와 inline values다](2026-12-argocd-source-is-helm-chart-with-inline-values.md) - push 권한 없이 재현하려고 Git 대신 podinfo chart를 쓴다.
* [캘린더 문서는 시나리오 2의 CLI로 만든다](2026-12-calendar-is-created-by-cli-not-terraform.md) - 등록이 학습 대상이고 이벤트 시각이 실행 시점마다 달라서 Terraform 밖에 둔다.
