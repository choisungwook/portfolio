# linux_snapshot_troubleshooting

리눅스 서버 장애 시 프로세스별 disk IO, 네트워크, 메모리 카운터를 n초 간격으로 스냅샷 비교하는 기법(sysstat, nstat, below) 핸즈온이다.

글로벌 규칙은 @../../AGENTS.md 를 따른다.

## 상태

below, TCP 재전송, 프로세스별 swap은 실행 환경 제약으로 이론만 있다. cgroup v2·swap·netem이 있는 리눅스 서버에서 실습을 추가할 수 있다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.
