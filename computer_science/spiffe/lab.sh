# 실습용 단축 명령이다. computer_science/spiffe에서 `source lab.sh`로 불러온다.
# zsh는 변수에 담은 명령을 단어로 나누지 않으므로 함수로 정의한다.
SOCKET=/run/spire/sockets/agent.sock

# on <서비스> <명령...>: 컨테이너 안에서 명령을 실행한다
on() { docker compose exec -T "$@"; }

# shop|bank <spire-server 하위 명령...>: 각 trust domain의 SPIRE Server CLI
shop() { on shop-server /opt/spire/bin/spire-server "$@"; }
bank() { on bank-server /opt/spire/bin/spire-server "$@"; }

# fetch <서비스>: 그 컨테이너가 Workload API로 받는 X.509-SVID를 출력한다
fetch() { on "$1" spire-agent api fetch x509 -socketPath "$SOCKET"; }

# entry_id <server 함수> <SPIFFE ID>: registration entry ID를 찾는다
entry_id() { "$1" entry show -spiffeID "$2" | awk '/^Entry ID/ {print $4; exit}'; }
