# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-12-19

* **Creation**: [Lambda는 이벤트 본문이 아니라 GetCalendarState 결과를 따른다](decisions/2026-12-lambda-follows-calendar-state-not-event.md) 결정 기록. 이벤트 전달이 best-effort이고 최대 15분 오차가 있어서 남긴다.
* **Creation**: [Argo CD Application의 source는 공개 Helm chart와 inline values다](decisions/2026-12-argocd-source-is-helm-chart-with-inline-values.md) 결정 기록. Git source를 쓰지 않은 이유를 남긴다.
* **Creation**: [캘린더 문서는 시나리오 2의 CLI로 만든다](decisions/2026-12-calendar-is-created-by-cli-not-terraform.md) 결정 기록. Terraform이 캘린더를 만들지 않는 이유를 남긴다.
