# 실습 환경 구성

모든 시나리오는 Docker 한 대에서 돕니다. SPIRE Server 두 개(`shop.test`, `bank.test`), SPIRE Agent 두 개, 실습용 workload 컨테이너 네 개를 Docker Compose로 띄웁니다. 클라우드 계정과 Kubernetes는 필요하지 않습니다.

## 준비물

| 항목 | 검증한 버전 | 비고 |
|---|---|---|
| Docker Desktop | 29.9.3 (macOS, Apple Silicon) | cgroup v2. Intel Mac과 Linux는 검증하지 않았습니다 |
| SPIRE | 1.16.0 (`ghcr.io/spiffe/spire-server`, `spire-agent`) | compose가 받습니다 |
| go-spiffe | v2.10.0 | workload 이미지 빌드 중에 받습니다. 호스트에 Go가 없어도 됩니다 |
| zsh 또는 bash | | `lab.sh`의 함수를 씁니다 |
| python3 | macOS 기본 | JWT와 bundle JSON을 읽을 때 씁니다 |

## 구성 요소

| 서비스 | 역할 | 소켓·포트 |
|---|---|---|
| `shop-server` | `shop.test` trust domain의 SPIRE Server. CA와 registration entry를 가집니다 | agent용 8081, bundle endpoint 8443 |
| `bank-server` | `bank.test` trust domain의 SPIRE Server. federation 실습의 상대편입니다 | 8081, 8443 |
| `shop-agent`, `bank-agent` | 각 trust domain의 SPIRE Agent. `agent` profile이라 [2번 시나리오](2-attestation.md)에서 직접 띄웁니다 | `shop-socket`, `bank-socket` 볼륨의 `agent.sock` |
| `order`, `payment`, `intruder` | `shop-socket`을 마운트한 workload. label `app`만 다릅니다 | mTLS 9443, JWT 9080 |
| `ledger` | `bank-socket`을 마운트한 `bank.test` workload | 9443 |

agent는 `pid: host`와 Docker socket을 씁니다. Workload API로 연결한 프로세스의 PID에서 컨테이너 ID를 찾고, Docker API로 그 컨테이너의 label과 이미지를 읽기 때문입니다. 이 권한이 무엇을 뜻하는지는 [7번 시나리오](7-limits.md)에서 다룹니다.

## 환경 기동

실습 명령은 모두 이 workspace 디렉터리에서 실행합니다. 첫 실행은 workload 이미지를 빌드하므로 1~2분 걸립니다.

```bash
cd computer_science/spiffe
docker compose up -d --build
```

서버 두 개와 workload 네 개가 `Up`이면 준비가 끝납니다. agent는 아직 없습니다.

```bash
docker compose ps --format '{{.Service}} {{.Status}}'
```

이후 문서의 명령은 `lab.sh`의 단축 함수를 씁니다. 새 터미널을 열 때마다 한 번 불러옵니다.

```bash
source lab.sh
```

| 함수 | 하는 일 |
|---|---|
| `on <서비스> <명령>` | `docker compose exec -T`로 컨테이너 안에서 실행 |
| `shop <하위 명령>`, `bank <하위 명령>` | 각 SPIRE Server의 `spire-server` CLI |
| `fetch <서비스>` | 그 컨테이너 안에서 `spire-agent api fetch x509` 실행 |
| `entry_id <shop\|bank> <SPIFFE ID>` | registration entry ID 조회 |

## 환경 정리

volume까지 지워야 SPIRE Server의 CA 키와 datastore, agent가 저장한 SVID가 함께 사라집니다. `bootstrap/`에 남은 trust bundle과 join token도 지웁니다. 다시 시작할 때 예전 bundle을 쓰면 agent가 새 서버를 믿지 못합니다.

```bash
docker compose --profile agent down -v
```

```bash
rm -f bootstrap/*.pem bootstrap/*-join-token bootstrap/*.spiffe
```

workload 이미지도 지우려면 다음을 실행합니다.

```bash
docker image rm spiffe-workload
```
