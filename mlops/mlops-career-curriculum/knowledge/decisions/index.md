# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

concept를 추가할 때마다 `* [제목](파일명.md) - 한 문장 요약.` 형식으로 여기에 한 줄 추가한다. 수정하면 요약을 고치고, 삭제하면 줄을 지운다.

* [실습 GPU 환경은 RTX 5060(WSL2)을 기본으로, 안 되는 실습만 RunPod로 한다](2026-12-gpu-execution-environment.md) - RunPod는 컨테이너라 kind가 안 되어 서빙 벤치와 멀티 GPU에만 쓴다.
* [학습지는 주차별 정적 HTML과 three.js 입체도면으로 만든다](2026-12-threejs-worksheet.md) - 주차별 HTML과 허브, CDN importmap, 공통 module.
