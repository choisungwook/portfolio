---
type: Decision
title: LoRA 서빙은 실측 대신 외부 의존성 없는 브라우저 시뮬레이션과 명시한 비용 모델로 설명
description: three.js 없이 Canvas 2D로 3D를 그리고, 서빙 수치는 COST 상수의 가정에서 나온 값임을 문서에 밝힌다.
tags: [lora, serving, vllm, visualization]
generated: { by: claude-code/claude-fable-5-2, at: 2026-12-22T00:00:00Z }
sources:
  - id: viz
    resource: ../../viz/index.html
    title: 시뮬레이션 본체와 COST 상수
  - id: vllm-lora
    resource: https://docs.vllm.ai/en/latest/features/lora/
    title: vLLM LoRA Adapters 문서 (main, commit f093833 기준으로 확인)
---

# LoRA 서빙은 실측 대신 브라우저 시뮬레이션과 명시한 비용 모델로 설명

## 결정

- 3D는 외부 라이브러리 없이 Canvas 2D에 직접 투영한다. `viz/index.html` 하나로 끝나고 외부 요청은 0건이어야 한다. `scripts/verify.mjs`가 이를 검사한다.
- 장면 ③의 처리량과 응답 시간은 `COST` 상수의 가정에서 계산한다. 문서는 이 값을 실측으로 쓰지 않고, 가정 표를 수치 앞에 둔다.
- 시뮬레이션은 고정 seed와 고정 시간 간격(1/60초)으로 돌린다. 화면에서 60초를 기다린 값과 `runServing`이 한 번에 계산한 값이 같아야 문서의 표를 재현할 수 있다.
- 장면은 하나에 주장 하나, 조작 요소 최대 4개, 숫자 3개로 제한한다.
- vLLM 명령은 GPU 환경에서 실행하지 않았다. 4번 문서와 루트 README 목차에 미실습으로 표시했다.

## 이유

목표가 LoRA의 동기와 원리의 이해였고, 그 설명에 필요한 것은 방식 사이의 차이가 어디서 생기는지였다. 실측은 GPU, 모델, adapter 준비가 필요한 데 비해 "merge하면 batch를 섞지 못한다"는 구조적 차이는 비용 모델만으로 드러난다. 대신 가정이 결과를 좌우하므로 가정을 숨기면 독자가 15%나 0.05초 같은 값을 vLLM의 성능으로 읽는다[^viz].

처음에는 장면 ②에서 `ΔW`의 값을 막대 높이로 그렸으나 막대 576개가 `W`를 가려 무엇을 보라는 그림인지 읽히지 않았다. 값은 색의 진하기로만 나타내고 `W`, `ΔW`, `B`, `A`를 평평한 판 네 장으로 바꿨다.

장면 ③의 `maxLoras`는 batch 한 번 기준이지만 vLLM의 `--max-loras`는 실행 중인 요청 전체 기준이다[^vllm-lora]. 토큰 단위 생성을 모델링하지 않아서 생긴 차이이고, 4번 문서의 표에 적었다.

## 다음에 실측할 때

vLLM에서 base 요청과 adapter 요청의 TTFT, 처리량, adapter 교체 시간을 재면 `COST`의 `unmergedOverhead`와 `adapterLoad`를 실측값으로 바꿀 수 있다. 그때 4번 문서의 미실습 표시와 루트 README의 `(미실습)`을 함께 지운다.
