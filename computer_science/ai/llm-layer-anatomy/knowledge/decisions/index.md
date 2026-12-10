# Decisions

작업 중 내린 의사결정을 "결정 - 이유" 구조로 기록한다. 파일명은 `YYYY-MM-<주제>.md` 형식을 사용한다.

## 목록

* [MoE 성능 영향은 같은 모델의 top-k sweep으로 측정](2026-12-moe-measurement-design.md) - Granite 1b-a400m의 router top_k만 바꿔 active parameter의 영향을 분리하고, 큰 모델은 config와 safetensors 헤더만 읽는다.
