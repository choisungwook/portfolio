# Decisions

## 목록

* [buffer pool을 PRIMARY보다 작게 잡고, 재시작으로 cold 상태를 만들어 page 수로 비교한다](2026-12-measurement-setup.md) - USE INDEX 유무의 차이를 디스크 page 수로 재현하려고 정한 측정 조건과 날짜 조건 선택.
* [시각화는 three.js 3D 대신 1칸 1 page의 2D Canvas 격자로 만든다](2026-12-page-grid-visualization.md) - 읽은 page 수 차이를 왜곡 없이 보여 주려고 3D를 2D 좌우 비교로 바꾼 이유.
