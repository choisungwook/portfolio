# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

concept를 추가할 때마다 `* [제목](파일명.md) - 한 문장 요약.` 형식으로 여기에 한 줄 추가한다. 수정하면 요약을 고치고, 삭제하면 줄을 지운다.

* [Pod-level resources의 효과는 kubectl이 아니라 node의 cgroup 값으로 비교하고, 실측은 cgroup v1 sandbox에서 했다](2026-12-observe-via-cgroup-on-v1-sandbox.md) - 관측 지표를 cgroup으로 정한 이유와 실측 환경이 표준 kind 환경과 다른 점.
