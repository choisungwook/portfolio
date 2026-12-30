# 단기 토큰 핸즈온

영구 자격증명을 단기 토큰으로 바꾸는 원리를 로컬 로그 실습, 시각화, 영상 대본으로 다루는 workspace다.

글로벌 규칙은 @../../AGENTS.md를 따른다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.

## 수정할 때

- `lab/`을 고치면 `uv run lab/run.py all`이 종료 코드 0으로 끝나는지 확인하고 `results/lab-all.txt`와 `docs/5-handson-log.md`의 출력을 갱신한다
- 토큰 수명은 서비스가 바꾼다. 수명을 고칠 때는 `docs/`, `viz/index.html`을 함께 고친다
