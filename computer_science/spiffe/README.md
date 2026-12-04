# SPIFFE 핸즈온: 비밀값 없이 서비스 신원 증명하기

서비스끼리 API key나 사람이 발급한 인증서 없이 서로를 확인하는 SPIFFE를, 참조 구현인 SPIRE 1.16.0으로 Docker 한 대에서 실습합니다. attestation으로 신원을 받는 과정부터 SPIFFE ID로 인가하는 mTLS, TTL 60초에 약 30초마다 자동 교체되는 인증서, JWT-SVID, 두 trust domain의 federation까지 실행하고, 끝에서는 탈취한 SVID·label 위조·서버 장애처럼 SPIFFE가 막지 못하는 경우를 재현합니다.

## 문서

| 문서 | 내용 |
|---|---|
| [1-feature-map.md](docs/1-feature-map.md) | SPIFFE가 해결하는 문제, SPIFFE와 SPIRE의 경계, 용어, 대안 비교, 기능 지도 |
| [setup.md](docs/setup.md) | Docker Compose 환경 기동과 정리 |
| [2-attestation.md](docs/2-attestation.md) | join token node attestation과 Docker label workload attestation |
| [3-svid.md](docs/3-svid.md) | X.509-SVID와 trust bundle의 필드 |
| [4-mtls-rotation.md](docs/4-mtls-rotation.md) | SPIFFE ID 허용 목록 mTLS, 재시작 없는 인증서 교체 |
| [5-jwt-svid.md](docs/5-jwt-svid.md) | JWT-SVID의 audience 검증과 bearer token 재사용 |
| [6-federation.md](docs/6-federation.md) | `shop.test`와 `bank.test` 사이의 bundle 교환과 `federatesWith` |
| [7-limits.md](docs/7-limits.md) | 탈취한 SVID, label 위조, entry 삭제, Docker socket, 서버 장애, join token 재사용 |
| [troubleshooting.md](docs/troubleshooting.md) | 실습 중 겪은 문제와 해결 |

## 실습 코드

| 경로 | 내용 |
|---|---|
| [compose.yaml](compose.yaml) | SPIRE Server 2개, Agent 2개, workload 4개 |
| [spire/](spire/) | trust domain별 `server.conf`, `agent.conf` |
| [workload/main.go](workload/main.go) | go-spiffe로 만든 mTLS 서버·클라이언트, SVID 감시, JWT 검증 서버 |
| [workload/Dockerfile](workload/Dockerfile) | workload 이미지. `spire-agent` CLI를 Workload API 클라이언트로 포함 |
| [lab.sh](lab.sh) | 실습 명령을 줄여 주는 셸 함수 |
| `bootstrap/` | 실습 중 만드는 trust bundle과 join token. git에 올리지 않습니다 |
