# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-12-17

* **Creation**: [Pod-level resources의 효과는 kubectl이 아니라 node의 cgroup 값으로 비교하고, 실측은 cgroup v1 sandbox에서 했다](decisions/2026-12-observe-via-cgroup-on-v1-sandbox.md) 결정 기록. API로는 두 방식의 차이가 보이지 않고, 실측 환경이 독자의 kind 환경과 달라 다음 작업이 출력 차이를 오해하지 않도록 남긴다.
