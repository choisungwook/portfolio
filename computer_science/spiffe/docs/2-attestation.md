# 2. Attestation: 비밀값 없이 신원을 받는 과정

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | node attestation과 workload attestation |
| 쓰는 도구 | SPIRE join token node attestor, Docker workload attestor |
| 입력 | [setup](setup.md)으로 띄운 서버 2개와 workload 컨테이너 |
| 작업 | 1. trust bundle과 join token 준비 2. agent 기동 3. registration entry 생성 4. 등록·미등록 workload 비교 |
| 달성할 것 | `order`와 `payment`만 SVID를 받고, 같은 소켓을 마운트한 `intruder`는 거부되는 것을 확인합니다 |

## Attestation은 두 단계로 나뉜다

공항 출입국에 빗대면 이해가 쉽습니다. 먼저 항공사(agent)가 공항(SPIRE Server)에 정식 운항 허가를 받아야 하고, 그다음 승객(workload)은 항공사 카운터에서 여권을 확인받아야 탑승권(SVID)을 받습니다. 승객은 공항과 직접 이야기하지 않습니다.

- **node attestation**은 agent가 서버에게 "나는 믿을 수 있는 노드에서 돈다"를 증명하는 단계입니다. 성공하면 agent는 자기 SVID(`spiffe://shop.test/spire/agent/...`)를 받고, 이후 서버와의 통신을 그 SVID로 mTLS 인증합니다. 근거로 클라우드의 인스턴스 identity document, TPM, Kubernetes ServiceAccount token 등을 쓸 수 있고, 이 실습은 가장 단순한 join token을 씁니다.
- **workload attestation**은 workload가 agent의 Unix domain socket(Workload API)에 연결했을 때 일어납니다. agent는 소켓의 peer credential로 호출한 프로세스의 PID를 알아내고, 그 PID로 커널(`/proc`)과 Docker API를 조회해 selector를 만듭니다. workload는 아무것도 제출하지 않습니다.

두 번째 단계에서 workload가 아무것도 제출하지 않는다는 점이 secret zero를 없애는 핵심입니다. 소켓은 누구나 연결할 수 있지만, 어떤 신원을 받을지는 workload가 아니라 agent가 관찰한 사실로 정해집니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| join token | 서버가 발급하는 일회용 node attestation 비밀값. 한 번 쓰면 재사용할 수 없습니다 | `bootstrap/shop-join-token` |
| bootstrap trust bundle | agent가 처음 서버에 접속할 때 서버 인증서를 검증하려고 미리 받는 CA 인증서 | `bootstrap/shop-bundle.pem` |
| parent ID | entry가 어느 agent(노드) 아래에서만 유효한지 정하는 SPIFFE ID | `spiffe://shop.test/node/docker-host` |
| selector | workload attestor가 관찰한 속성 | `docker:label:app:order` |

### 이 기능을 시스템이 제공해야 하는 이유

workload가 직접 "나는 order다"라고 주장하게 두면, 그 주장을 믿을 근거로 결국 비밀값이 필요해집니다. attestation은 그 근거를 workload 밖(커널, 컨테이너 런타임, 클라우드)에서 가져오므로 workload 이미지와 설정에 비밀값이 전혀 없습니다. 이 실습의 `order` 이미지에도 인증서나 key가 없습니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `shop-server` | join token 발급, node attestation 검증, registration entry 보관, SVID 서명 |
| `shop-agent` | node attestation 후 자기에게 해당하는 entry를 서버에서 받아 캐시하고, Workload API로 workload를 확인해 SVID 전달 |
| Docker workload attestor | PID에서 컨테이너 ID를 찾아 Docker API로 label, 이미지 정보를 selector로 변환 |
| `order`, `payment`, `intruder` | 같은 이미지, 같은 소켓. label `app`만 다릅니다 |

## 흐름

join token으로 agent가 신원을 얻은 뒤, workload가 소켓에 연결해 SVID를 받기까지의 순서입니다.

```mermaid
sequenceDiagram
  participant Op as 운영자
  participant S as shop-server
  participant A as shop-agent
  participant W as order 컨테이너
  Op->>S: token generate -spiffeID .../node/docker-host
  Op->>A: join token + bootstrap bundle 전달
  A->>S: AttestAgent(join token)
  S-->>A: agent SVID (token은 소멸)
  Op->>S: entry create (parent=node/docker-host, selector=docker:label:app:order)
  A->>S: 5초마다 내 노드에 해당하는 entry 동기화
  W->>A: Workload API 연결 (unix socket)
  A->>A: PID 확인, Docker API로 label 조회
  A-->>W: X.509-SVID spiffe://shop.test/order
```

## 실습

### 1. agent 없는 상태의 Workload API 확인

agent가 없으면 소켓 파일 자체가 없습니다. workload 이미지 안의 `spire-agent api fetch`는 SPIFFE Workload API 클라이언트로만 동작합니다.

```bash
source lab.sh
fetch order
```

```text
rpc error: code = Unavailable desc = connection error: desc = "transport: Error while dialing: dial unix /run/spire/sockets/agent.sock: connect: no such file or directory"
```

### 2. bootstrap trust bundle과 join token 준비

agent는 서버에 처음 접속할 때 서버 인증서를 검증할 CA가 필요하고, 서버는 agent가 정당한 노드인지 판단할 근거가 필요합니다. 두 값을 서버 CLI로 꺼내 `bootstrap/` 디렉터리에 둡니다. 운영에서는 이 전달 경로가 신뢰의 출발점이므로 사람이 아닌 프로비저닝 도구가 맡고, 클라우드라면 join token 대신 인스턴스 identity document를 씁니다.

```bash
for d in shop bank; do
  on $d-server /opt/spire/bin/spire-server bundle show > bootstrap/$d-bundle.pem
  on $d-server /opt/spire/bin/spire-server token generate \
    -spiffeID spiffe://$d.test/node/docker-host | awk '{printf "%s", $2}' > bootstrap/$d-join-token
done
ls bootstrap
```

```text
bank-bundle.pem  bank-join-token  shop-bundle.pem  shop-join-token
```

`-spiffeID`를 주면 서버가 node attestation 성공 시 `spiffe://shop.test/node/docker-host` entry를 자동으로 만듭니다. 이 ID를 workload entry의 parent로 쓰면 "이 노드의 agent만 order SVID를 발급할 수 있다"는 범위가 생깁니다. token 기본 TTL은 600초이므로 10분 안에 다음 단계를 실행합니다.

### 3. agent 기동과 node attestation 확인

```bash
docker compose --profile agent up -d
sleep 5
shop agent list
```

```text
Found 1 attested agent:

SPIFFE ID         : spiffe://shop.test/spire/agent/join_token/40b5dcc8-b46a-492b-88c1-58661f171e4e
Attestation type  : join_token
Expiration time   : 2026-12-02 00:34:09 +0000 UTC
Serial number     : 194725451120215219985105262883675431741
Can re-attest     : false
Agent version     : 1.16.0
```

agent SPIFFE ID에 token 값이 들어가므로 실행마다 달라집니다. `Can re-attest: false`는 join token이 일회용이라 agent가 SVID를 잃으면 같은 token으로 다시 attestation할 수 없다는 뜻입니다. 이 동작은 [7번 시나리오](7-limits.md#6-join-token-재사용-시도)에서 확인합니다. agent 로그에는 다음 줄이 남습니다.

```bash
docker compose logs shop-agent --no-log-prefix | grep -E 'Node attestation|Starting agent APIs' | cut -c1-200
```

```text
time="2026-12-01T23:34:09Z" level=info msg="Node attestation was successful" reattestable=false spiffe_id="spiffe://shop.test/spire/agent/join_token/40b5dcc8-...
time="2026-12-01T23:34:09Z" level=info msg="Starting agent APIs" address=/run/spire/sockets/agent.sock apis="Workload and SDS APIs" network=unix
```

### 4. entry 없는 workload의 요청 거부 확인

소켓은 생겼지만 서버에 `order` 규칙이 없으므로 agent는 신원을 주지 않습니다.

```bash
fetch order
```

```text
rpc error: code = PermissionDenied desc = no identity issued
```

### 5. registration entry 생성

`order`와 `payment`에 각자의 label을 selector로 하는 entry를 만듭니다. `-x509SVIDTTL 60`은 이후 시나리오에서 교체와 만료를 몇 분 안에 관찰하려고 기본값 1시간을 줄인 것입니다.

```bash
for app in order payment; do
  shop entry create \
    -parentID spiffe://shop.test/node/docker-host \
    -spiffeID spiffe://shop.test/$app \
    -selector docker:label:app:$app \
    -x509SVIDTTL 60
done
```

```text
Entry ID         : e65a94e0-66a3-4fdd-8202-1667fdb6b635
SPIFFE ID        : spiffe://shop.test/order
Parent ID        : spiffe://shop.test/node/docker-host
Revision         : 0
X509-SVID TTL    : 60
JWT-SVID TTL     : default
Selector         : docker:label:app:order
...
```

### 6. 등록된 workload와 미등록 workload 비교

agent는 `sync_interval`(기본 5초)마다 서버에서 entry를 받아오므로 10초쯤 기다린 뒤 확인합니다.

```bash
sleep 10
fetch order
fetch intruder
```

```text
Received 1 svid after 4.088ms

SPIFFE ID:  spiffe://shop.test/order
SVID Valid After: 2026-12-01 23:37:12 +0000 UTC
SVID Valid Until: 2026-12-01 23:38:22 +0000 UTC
CA #1 Valid After: 2026-12-01 23:33:52 +0000 UTC
CA #1 Valid Until: 2026-12-02 23:34:02 +0000 UTC

rpc error: code = PermissionDenied desc = no identity issued
```

`order`와 `intruder`는 같은 이미지에서 같은 명령을 실행하고 같은 소켓을 마운트했습니다. 차이는 compose가 붙인 label 하나뿐이고, agent는 그 label을 Docker API에서 읽어 판단했습니다. agent 로그는 거부한 요청의 PID와 `registered=false`를 남깁니다.

```bash
docker compose logs shop-agent --no-log-prefix | grep 'No identity issued' | tail -1 | cut -c1-170
```

```text
time="2026-12-01T23:37:30Z" level=error msg="No identity issued" method=FetchX509SVID pid=11247 registered=false service=WorkloadAPI
```

## 부록. 실무에서 얻는 것

- selector를 무엇으로 고르느냐가 곧 보안 경계입니다. label은 컨테이너를 띄울 수 있는 사람이라면 누구나 붙일 수 있으므로, 이 실습의 selector는 "Docker를 다룰 수 있는 사람은 아무 신원이나 가질 수 있다"는 뜻이 됩니다. 이미지 digest를 함께 거는 방법과 그 한계는 [7번 시나리오](7-limits.md#2-docker-label-위조)에 있습니다.
- entry 변경은 즉시 반영되지 않고 agent 동기화 주기만큼 늦습니다. 배포 파이프라인이 entry를 만들고 곧바로 workload를 띄우면 처음 몇 초는 `PermissionDenied`가 납니다. go-spiffe 같은 SDK는 이 오류를 재시도하므로 애플리케이션이 죽지는 않지만, 시작 시간이 그만큼 늘어납니다.
- parent ID를 노드 단위로 나누면 한 노드의 agent가 탈취되어도 다른 노드용 entry의 SVID는 발급받지 못합니다. 이 실습은 노드가 하나라 모든 entry가 같은 parent를 씁니다.

## 참고 문서

1. [SPIRE join token node attestor](https://github.com/spiffe/spire/blob/v1.16.0/doc/plugin_server_nodeattestor_jointoken.md)
2. [SPIRE Docker workload attestor](https://github.com/spiffe/spire/blob/v1.16.0/doc/plugin_agent_workloadattestor_docker.md)
3. [SPIFFE Workload API 명세](https://github.com/spiffe/spiffe/blob/main/standards/SPIFFE_Workload_API.md)
