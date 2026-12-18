# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

concept를 추가할 때마다 `* [제목](파일명.md) - 한 문장 요약.` 형식으로 여기에 한 줄 추가한다. 수정하면 요약을 고치고, 삭제하면 줄을 지운다.

* [buffer pool을 PRIMARY보다 작게 잡고, 재시작으로 cold 상태를 만들어 page 수로 비교한다](2026-12-measurement-setup.md) - USE INDEX 유무의 차이를 디스크 page 수로 재현하려고 정한 측정 조건과 날짜 조건 선택.
* [시각화는 three.js 3D 대신 1칸 1 page의 2D Canvas 격자로 만든다](2026-12-page-grid-visualization.md) - 읽은 page 수 차이를 왜곡 없이 보여 주려고 3D를 2D 좌우 비교로 바꾼 이유.
