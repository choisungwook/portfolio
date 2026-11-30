# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-11-30

* **Update**: 핸즈온을 주제별 workspace 4개(kgateway, vllm-semantic-router, vllm-bench, vllm-warmup)로 나누면서 이 번들을 vllm-semantic-router로 옮김. 결정 내용은 바뀌지 않음.

* **Creation**: [모델 선택은 Envoy 계열 + ext_proc로 설계한다](decisions/2026-11-envoy-extproc-over-agentgateway.md) 결정 기록. agentgateway를 기본안에서 뺀 이유를 남기고, kgateway 대 Envoy Gateway는 미결정임을 함께 남긴다.
