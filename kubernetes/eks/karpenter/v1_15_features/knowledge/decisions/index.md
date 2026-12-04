# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

concept를 추가할 때마다 `* [제목](파일명.md) - 한 문장 요약.` 형식으로 여기에 한 줄 추가한다. 수정하면 요약을 고치고, 삭제하면 줄을 지운다.

* [노드 수리 실습은 EKS 대신 kind와 Karpenter KWOK provider로 한다](2026-12-kwok-for-node-repair-handson.md) - 수리 시나리오를 kind+KWOK로 재현하고 NodePool 노드를 6개로 둔 이유(20% 차단 임계값 2).
