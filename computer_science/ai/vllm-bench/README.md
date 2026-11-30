# (실습안함) vllm bench 동작 원리: 요청 도착 시각과 스트리밍 chunk로 계산하는 지연 시간

이 핸즈온은 아직 실습하지 않은 이론 정리입니다. 실습 코드와 측정 결과는 없습니다.

`vllm bench serve`가 출력하는 TTFT, TPOT, ITL이 어떤 시각의 차이인지, 요청 도착 시각을 gamma 분포로 만드는 방식, 기본 제공 데이터셋과 Mooncake trace 재생 방법을 다룹니다. 게이트웨이와 라우터를 거친 지연 시간을 비교하는 측정 설계는 [vLLM Semantic Router](../vllm-semantic-router/) 핸즈온에 있습니다.

## 문서

| 번호 | 문서 | 내용 |
|---|---|---|
| 1 | [vllm bench 동작 원리](docs/1-vllm-bench.md) | 도착 시각 생성, 기본 데이터셋, Mooncake trace 재생, 지표 계산, 해석할 때 주의할 점 |
