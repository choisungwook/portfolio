# MySQL USE INDEX 핸즈온

MySQL 8.4의 index hint(`USE INDEX`) 문법, 사용 전후 성능 차이, `COUNT(*)`에 쓰는 의미, 잘못 쓰거나 남용했을 때의 손해를 docker compose로 실측하고, 읽은 page 수를 2D 시각화 자료로 비교하는 핸즈온이다.

글로벌 규칙은 @../../AGENTS.md 를 따른다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.
