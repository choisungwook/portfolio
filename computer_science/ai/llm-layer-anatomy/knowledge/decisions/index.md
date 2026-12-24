# Decisions

## 목록

* [MoE 성능 영향은 같은 모델의 top-k sweep으로 측정](2026-12-moe-measurement-design.md) - Granite 1b-a400m의 router top_k만 바꿔 active parameter의 영향을 분리하고, 큰 모델은 config와 safetensors 헤더만 읽는다.
