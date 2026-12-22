# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

* [시뮬레이션 engine은 실제 vLLM KVCacheManager에 연산을 재생해 대조한다](2026-12-verify-engine-against-kv-cache-manager.md) - GPU 없이 block id 단위로 정확성을 확인하는 방법과 대조 범위.
* [3D 화면은 library 없이 Canvas 2D에 직접 투영한다](2026-12-canvas-2d-without-3d-library.md) - 외부 요청 없는 단일 HTML을 유지하려는 선택.
