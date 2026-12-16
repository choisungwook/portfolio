# MySQL USE INDEX 핸즈온

MySQL 8.4의 index hint(`USE INDEX`)가 optimizer의 인덱스 선택을 어떻게 바꾸는지, `COUNT(*)`와 함께 쓰면 무엇이 달라지는지 docker compose로 실측하고 three.js 3D 자료로 내부 동작을 설명하는 핸즈온이다.

글로벌 규칙은 @../../AGENTS.md 를 따른다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.
