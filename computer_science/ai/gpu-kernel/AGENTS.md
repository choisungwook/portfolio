# gpu-kernel

GPU 커널의 launch 비용과 그 비용을 줄이는 fusion, CUDA graph의 원리를 정리하고 PyTorch와 vLLM으로 측정하는 핸즈온이다.

글로벌 규칙은 @../../../AGENTS.md 를 따른다.

## 상태

이론 문서와 실습 자료만 있고 실행한 적이 없다. 스크립트는 `ruff`와 `py_compile`만 통과했다. 실습을 진행하면 `docs/2-handson-plan.md`의 가설 칸은 그대로 두고 실측 칸을 채운 뒤 루트 README 목차의 `(실습안함)` 표시를 지운다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
