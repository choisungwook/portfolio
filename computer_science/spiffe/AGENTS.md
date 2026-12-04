# SPIFFE 핸즈온

SPIRE 1.16.0과 go-spiffe로 attestation, X.509·JWT-SVID, mTLS, federation, 한계를 Docker Compose에서 실습하는 workspace다.

글로벌 규칙은 @../../AGENTS.md를 따른다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.

## 수정할 때

- 문서의 출력은 SPIRE 1.16.0, go-spiffe v2.10.0 실측값이다. 버전을 바꾸면 2~7번 시나리오를 처음부터 다시 실행해 출력을 고친다
- 시나리오는 앞 단계의 상태(entry, 실행 중인 서버)에 의존한다. 2번부터 순서대로 실행해 검증한다
- 실습 명령은 zsh에서도 돌아야 한다. 변수에 명령을 담지 말고 `lab.sh` 함수를 쓴다
