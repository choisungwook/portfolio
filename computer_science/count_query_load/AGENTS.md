# COUNT 쿼리 호출 수와 DB·API 부하 핸즈온

인덱스를 타는 COUNT 쿼리 API의 호출 수를 늘리며 PostgreSQL CPU, API pool 대기, 무관한 API의 latency가 함께 나빠지는 과정을 docker compose로 재현하는 핸즈온이다.

글로벌 규칙은 @../../AGENTS.md 를 따른다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.
