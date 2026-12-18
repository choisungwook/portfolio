# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-12-18

* **Creation**: [시각화는 three.js 3D 대신 1칸 1 page의 2D Canvas 격자로 만든다](decisions/2026-12-page-grid-visualization.md) 결정 기록. 3D의 축척 압축 문제와 2D로 바꾼 이유를 남긴다.
* **Update**: [buffer pool을 PRIMARY보다 작게 잡고, 재시작으로 cold 상태를 만들어 page 수로 비교한다](decisions/2026-12-measurement-setup.md) 날짜 조건 선택에 `'2026-01-02'` 역전 사례를 더하고, 시간이 날마다 흔들린 관측을 반영한다.

## 2026-12-15

* **Creation**: [MySQL 실행 계획은 통계가 같아도 buffer pool 내용에 따라 바뀔 수 있다](topics/plan-depends-on-buffer-pool.md) topic 기록. 재시작과 풀 스캔만으로 COUNT 쿼리의 계획이 바뀌는 것을 관측해 다른 DB 핸즈온의 측정 순서에 반영하려고 남긴다.
* **Creation**: [buffer pool을 PRIMARY보다 작게 잡고, 재시작으로 cold 상태를 만들어 page 수로 비교한다](decisions/2026-12-measurement-setup.md) 결정 기록. 어느 상태 변수를 지표로 쓰고 날짜 조건을 왜 고정했는지 남긴다.
