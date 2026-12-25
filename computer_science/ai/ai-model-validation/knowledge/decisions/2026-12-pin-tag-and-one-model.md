---
type: Decision
title: 모델은 태그를 끝까지 쓰고 한 번에 하나만 메모리에 올린다
description: 압축 방식까지 적힌 태그를 쓰고 실행 전에 여유 메모리를 확인한다
tags: [ollama, evaluation, memory]
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-25T15:30:00Z }
---

## 결정

`gemma4:e2b-it-q4_K_M`처럼 압축 방식까지 적힌 태그를 쓰고, `origin.py`가 공식 저장소의 manifest 해시와 비교한다. `memory.py`는 모델 크기의 1.15배에 2GiB를 더한 여유가 없으면 시작하지 않고, 앞 모델이 내려간 것을 확인한 뒤 다음 모델을 올린다.

## 이유

- Ollama 0.40.25는 Mac에서 `gemma4:e2b`를 받을 때 4.6GB GGUF가 아니라 7.5GB MLX 파일을 준다. 압축 방식이 달라 `gemma3:4b`(Q4_K_M)와 공정하게 비교할 수 없다.
- 16GB M4 Mac의 여유는 약 9GiB라 9.6GB인 `gemma4:e4b`는 swap을 일으킬 수 있다.
- macOS의 free와 inactive만 더하면 여유를 실제보다 적게 센다. wired, anonymous, compressor를 전체에서 빼는 쪽이 맞다.
- Ollama 0.21.0은 두 모델을 받지 못한다(412). 업그레이드가 필요하다.
