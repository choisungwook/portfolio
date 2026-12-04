# S3와 Parquet 핸즈온

AWS Emulator의 S3에 같은 데이터를 CSV와 Parquet으로 저장해 용량, 쿼리 비용, Parquet이 불리한 경우를 재는 workspace다.

글로벌 규칙은 @../../AGENTS.md를 따른다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.

## 수정할 때

- 문서의 수치는 emulator v1.0.978, DuckDB 2.0.1, pyarrow 26.0.1 실측값이다. `lab/pyproject.toml`의 버전이나 `lab/events.py`의 데이터를 바꾸면 모든 시나리오를 다시 실행해 수치를 고친다
- emulator S3는 전체 1GiB 근처에서 업로드를 거부한다. 실습 순서와 삭제 단계가 이 한도에 맞춰져 있다
- 다이어그램은 `imgs/haru/`의 spec JSON을 고쳐 다시 만든다. 프롬프트 txt는 직접 고치지 않는다
