# LLM 레이어 구성과 MoE 핸즈온

LLM을 구성하는 레이어(embedding, attention, FFN, MoE, norm, LM head)의 명칭과 성능 영향을 정리하고, Hugging Face의 `config.json`과 safetensors 헤더, CPU 추론으로 확인하는 핸즈온이다.

@../../../AGENTS.md

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../.claude/rules/knowledge.md)를 따른다.
