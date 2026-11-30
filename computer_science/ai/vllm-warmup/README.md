# (실습안함) vLLM 워밍업: 첫 요청이 느린 이유와 트래픽 전에 첫 실행 비용을 끝내는 설계

이 핸즈온은 아직 실습하지 않은 설계 단계입니다. 실습 코드와 측정 결과는 없습니다.

vLLM이 기동 중에 실행하는 메모리 프로파일링, `torch.compile`, CUDA graph capture와, 그 뒤에도 남는 첫 실행 비용을 구분합니다. Kubernetes `startupProbe`와 `readinessProbe`로 워밍업이 끝난 Pod만 트래픽을 받게 하는 설계와, 효과를 재는 테스트 설계를 다룹니다. 측정에 쓰는 도구 원리는 [vllm bench 동작 원리](../vllm-bench/)에 있습니다.

## 문서

| 번호 | 문서 | 내용 |
|---|---|---|
| 1 | [vLLM 워밍업](docs/1-vllm-warmup.md) | 첫 실행이 느린 원리, 워밍업을 하지 않을 때 달라지는 것, 엔진 내부 워밍업과 애플리케이션 워밍업, readiness 설계, 테스트 설계 |
