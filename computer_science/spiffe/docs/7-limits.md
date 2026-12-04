# 7. SPIFFE가 막지 못하는 것과 장애 동작

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 짧은 TTL과 attestation이 보장하는 범위, 그 바깥 |
| 쓰는 도구 | 앞 시나리오의 모든 도구, `docker run`, `docker compose stop` |
| 입력 | [4번 시나리오](4-mtls-rotation.md)에서 띄운 `payment` mTLS 서버 |
| 작업 | 1. 탈취한 SVID 2. label 위조 3. entry 삭제 4. Docker socket 권한 5. 서버 장애 6. join token 재사용 |
| 달성할 것 | 도입 전에 "SVID가 짧다"는 말이 무엇을 보장하고 무엇을 보장하지 않는지 시간 단위로 말할 수 있습니다 |

## SPIFFE의 보안 모델이 기대는 두 가지

SPIFFE의 보안은 두 가지 가정 위에 있습니다. 첫째, SVID가 유출되어도 TTL이 짧으니 피해 시간이 짧다. 둘째, attestation이 관찰한 속성은 workload가 위조할 수 없다. 이 시나리오는 두 가정이 깨지는 지점을 하나씩 재현합니다. SPIFFE가 나쁘다는 뜻이 아니라, 어디에 보완 장치를 둬야 하는지 정하기 위한 실험입니다.

| 가정 | 깨지는 경우 | 이 문서의 단계 |
|---|---|---|
| 짧은 TTL이 피해를 제한한다 | TTL 동안은 탈취한 SVID가 유효. 폐기(revocation) 수단이 없음 | 1, 3 |
| attestation 속성은 위조할 수 없다 | 컨테이너를 띄울 수 있는 사람이 label이나 이미지를 고름 | 2, 4 |
| 서버가 늘 응답한다 | 서버가 TTL보다 오래 멈추면 통신 중단 | 5 |

## 실습

### 1. 탈취한 X.509-SVID 사용

`order` 컨테이너에서 SVID와 개인 키를 파일로 꺼내 `intruder`에 복사합니다. 컨테이너 탈취나 잘못 마운트된 볼륨으로 파일이 유출된 상황입니다.

```bash
source lab.sh
on order sh -c "mkdir -p /tmp/s && spire-agent api fetch x509 -socketPath $SOCKET -write /tmp/s >/dev/null; tar -C /tmp -cf - s" \
  | on intruder tar -C /tmp -xf -
on intruder openssl x509 -in /tmp/s/svid.0.pem -noout -enddate
on intruder curl -sk -m 5 --cert /tmp/s/svid.0.pem --key /tmp/s/svid.0.key https://payment:9443
```

```text
notAfter=Dec  1 23:41:36 2026 GMT
hello spiffe://shop.test/order
```

`payment`는 `intruder`를 `order`로 받아들였습니다. 서버가 확인할 수 있는 것은 인증서와 개인 키의 짝뿐이기 때문입니다. 75초 뒤 같은 명령을 다시 실행합니다.

```bash
sleep 75
on intruder curl -sk -m 5 --cert /tmp/s/svid.0.pem --key /tmp/s/svid.0.key https://payment:9443; echo "exit=$?"
on payment tail -1 /tmp/serve.log
```

```text
exit=56
23:41:59 http: TLS handshake error from 172.21.0.6:37576: x509svid: could not verify leaf certificate: x509: certificate has expired or is not yet valid: current time 2026-12-01T23:41:59Z is after 2026-12-01T23:41:36Z
```

`order`는 그사이 새 SVID를 받아 계속 동작하지만, 유출된 파일은 `notAfter`에서 쓸모가 없어졌습니다. 피해 시간은 TTL로 제한되며 이 실습에서는 최대 70초입니다. 반대로 TTL이 1시간이면 최대 1시간이고, 그동안 막을 방법이 없습니다.

### 2. Docker label 위조

[2번 시나리오](2-attestation.md)의 entry는 `docker:label:app:order` 하나만 봅니다. 그렇다면 Docker를 쓸 수 있는 사람은 전혀 다른 이미지에 같은 label을 붙여 `order`가 될 수 있습니다. SPIRE Agent 공식 이미지로 시험합니다.

```bash
docker run --rm --label app=order -v spiffe_shop-socket:/run/spire/sockets:ro \
  --entrypoint /opt/spire/bin/spire-agent ghcr.io/spiffe/spire-agent:1.16.0 \
  api fetch x509 -socketPath /run/spire/sockets/agent.sock | sed -n 3p
```

```text
SPIFFE ID:  spiffe://shop.test/order
```

위조에 성공했습니다. 이제 entry에 이미지 config digest selector를 더합니다. selector가 여럿이면 workload가 모두 가져야 entry에 해당합니다. `-federatesWith`는 [6번 시나리오](6-federation.md)에서 더한 값을 유지하려고 다시 지정합니다.

```bash
DIGEST=$(docker image inspect spiffe-workload --format '{{.Id}}')
shop entry update -entryID $(entry_id shop spiffe://shop.test/order) \
  -parentID spiffe://shop.test/node/docker-host -spiffeID spiffe://shop.test/order \
  -selector docker:label:app:order -selector docker:image_config_digest:$DIGEST \
  -x509SVIDTTL 60 -federatesWith spiffe://bank.test >/dev/null
sleep 10
fetch order | sed -n 3p
docker run --rm --label app=order -v spiffe_shop-socket:/run/spire/sockets:ro \
  --entrypoint /opt/spire/bin/spire-agent ghcr.io/spiffe/spire-agent:1.16.0 \
  api fetch x509 -socketPath /run/spire/sockets/agent.sock
docker run --rm --label app=order -v spiffe_shop-socket:/run/spire/sockets:ro \
  spiffe-workload spire-agent api fetch x509 -socketPath /run/spire/sockets/agent.sock | sed -n 3p
```

```text
SPIFFE ID:  spiffe://shop.test/order
rpc error: code = PermissionDenied desc = no identity issued
SPIFFE ID:  spiffe://shop.test/order
```

다른 이미지는 막혔지만, 같은 이미지로 띄운 새 컨테이너는 여전히 `order`가 됩니다. 이미지 digest는 "어떤 코드가 도는가"를 보장할 뿐 "누가 띄웠는가"는 보장하지 않습니다. `docker:image_id`는 digest가 아니라 이미지 이름이라서 같은 목적으로 쓸 수 없다는 점도 주의합니다([troubleshooting](troubleshooting.md)).

### 3. entry 삭제 후에도 남는 SVID

서비스를 퇴출하거나 탈취가 의심되어 entry를 지웠다고 가정합니다. `order`에서 5초마다 호출하는 `poll`을 띄워 둔 채 entry를 삭제합니다.

```bash
docker compose exec -d order sh -c 'timeout 110 workload poll https://payment:9443 spiffe://shop.test/payment >/tmp/poll.log 2>&1'
sleep 8
date -u +%T
shop entry delete -entryID $(entry_id shop spiffe://shop.test/order)
sleep 100
on order cut -c1-80 /tmp/poll.log
```

```text
23:42:08
Deleted entry with ID: e65a94e0-66a3-4fdd-8202-1667fdb6b635
23:42:00 200 server=spiffe://shop.test/payment serial=2d5f8250 body="hello spiff
23:42:05 200 server=spiffe://shop.test/payment serial=2d5f8250 body="hello spiff
...
23:42:55 200 server=spiffe://shop.test/payment serial=12f190db body="hello spiff
23:43:00 Get "https://payment:9443": remote error: tls: bad certificate
23:43:05 Get "https://payment:9443": remote error: tls: bad certificate
```

entry를 지운 23:42:08 이후에도 `order`는 50초 가까이 정상 호출했습니다. 삭제 시점에 이미 발급된 SVID는 서버도 agent도 회수하지 못하고, 수명이 끝나야 실패합니다. `payment` 로그에는 23:42:57에 만료된 인증서라는 이유가 남습니다. SPIRE는 X.509-SVID에 CRL이나 OCSP 같은 폐기 수단을 두지 않고 짧은 TTL로 대신합니다.

다음 단계를 위해 `order` entry를 다시 만듭니다.

```bash
shop entry create -parentID spiffe://shop.test/node/docker-host -spiffeID spiffe://shop.test/order \
  -selector docker:label:app:order -selector docker:image_config_digest:$DIGEST \
  -x509SVIDTTL 60 -federatesWith spiffe://bank.test >/dev/null
sleep 10
```

### 4. Docker socket을 가진 agent

이 실습의 agent는 `pid: host`와 `/var/run/docker.sock`을 가집니다([compose.yaml](../compose.yaml)). Docker workload attestor가 PID로 컨테이너를 찾고 label을 읽으려면 둘 다 필요합니다. 그런데 Docker socket에 접근할 수 있으면 호스트 root와 같은 권한으로 컨테이너를 만들 수 있으므로, agent가 탈취되면 노드 전체가 탈취됩니다. 2단계에서 본 것처럼 Docker를 쓸 수 있는 사람은 SPIFFE 신원도 고를 수 있습니다. 즉 이 구성의 실제 보안 경계는 "Docker API에 접근할 수 있는 사람"입니다.

Kubernetes의 `k8s` workload attestor도 같은 구조로 kubelet API를 조회하지만, 이때 경계는 "그 namespace에 그 ServiceAccount로 Pod을 만들 수 있는 사람"이 되어 RBAC으로 좁힐 수 있습니다. 이 차이가 운영 환경에서 Kubernetes attestation을 선호하는 이유입니다. 이 실습은 Kubernetes에서 실행하지 않았습니다.

### 5. SPIRE Server 장애

서버를 멈추고 `order`의 호출이 언제까지 이어지는지 봅니다.

```bash
docker compose exec -d order sh -c 'timeout 150 workload poll https://payment:9443 spiffe://shop.test/payment >/tmp/poll.log 2>&1'
sleep 6
date -u +%T
docker compose stop shop-server
sleep 100
on order cut -c1-100 /tmp/poll.log
```

```text
23:52:00
23:51:54 200 server=spiffe://shop.test/payment serial=28a19295 body="hello spiffe://shop.test/order\n"
...
23:52:39 200 server=spiffe://shop.test/payment serial=28a19295 body="hello spiffe://shop.test/order\n"
23:52:44 Get "https://payment:9443": remote error: tls: bad certificate
23:52:49 Get "https://payment:9443": remote error: tls: bad certificate
23:52:54 Get "https://payment:9443": x509svid: could not verify leaf certificate: x509: certificate has expired or is no
```

서버가 멈춘 뒤에도 40초쯤 호출이 이어졌습니다. agent가 가진 SVID가 아직 유효했기 때문입니다. agent는 그동안 동기화를 재시도하는데, 실패할 때마다 간격이 늘어납니다.

```bash
docker compose logs shop-agent --no-log-prefix --since 2m | grep 'Synchronize failed' | cut -c7-26
```

```text
2026-12-02T00:11:38Z
2026-12-02T00:11:44Z
2026-12-02T00:11:56Z
2026-12-02T00:12:13Z
2026-12-02T00:12:40Z
```

이 출력과 아래 복구 측정은 같은 절차를 다시 실행했을 때의 값이라 위 `poll.log`와 시각이 다릅니다. 간격이 6초, 12초, 17초, 27초로 늘었습니다. SPIRE Agent는 `sync_interval`(기본 5초)에서 시작해 실패마다 1.5배씩 늘리고 10% 무작위 편차를 더하며, 최대 8분까지 늘립니다. `order`와 `payment`의 SVID가 각각 만료되면서 처음에는 `payment`가 `order` 인증서를, 다음에는 `order`가 `payment` 인증서를 거부했습니다.

서버를 다시 켜고, `order`의 호출이 다시 성공할 때까지 5초마다 시도해 걸린 시간을 잽니다. `workload`는 결과를 stderr로 출력하므로 `2>&1`로 함께 받습니다.

```bash
date -u +%T
docker compose start shop-server
until on order workload call https://payment:9443 spiffe://shop.test/payment 2>&1 | grep -q ' 200 '; do sleep 5; done
date -u +%T
```

```text
00:13:17
00:13:22
```

이번에는 5초 만에 복구됐습니다. 마침 agent의 다음 재시도가 00:13:21이었기 때문입니다. 같은 절차를 한 번 더 실행했을 때는 마지막 재시도가 서버 기동 2초 전이었고, 다음 재시도까지 40초 넘게 통신이 끊긴 채였습니다. 복구 시간은 서버가 살아난 시각이 아니라 agent의 다음 재시도 시각이 정하며, 장애가 길수록 그 간격도 깁니다.

서버가 감당해야 할 무중단 시간은 TTL이 정합니다. 이 실습의 TTL 60초는 서버를 1분만 멈춰도 전체 통신이 끊긴다는 뜻입니다. SPIRE Agent의 `availability_target`(24시간 이상)을 설정하면 agent가 그만큼 버틸 수 있게 SVID를 일찍 갱신하므로, TTL을 정할 때 "서버를 몇 시간 동안 멈춰도 되는가"를 함께 정해야 합니다.

### 6. join token 재사용 시도

agent는 재시작해도 데이터 디렉터리에 저장한 SVID로 다시 붙습니다.

```bash
docker compose --profile agent restart shop-agent
sleep 5
docker compose logs shop-agent --no-log-prefix --since 10s | grep 'SVID loaded' | cut -c1-140
fetch order | sed -n 3p
```

```text
time="2026-12-01T23:50:30Z" level=info msg="SVID loaded" spiffe_id="spiffe://shop.test/spire/agent/join_token/40b5dcc8-...
SPIFFE ID:  spiffe://shop.test/order
```

데이터 디렉터리를 잃은 agent가 같은 join token으로 다시 attestation하는 상황은 빈 tmpfs를 쓰는 일회용 agent로 재현합니다. agent는 재시도를 계속하므로 30초 뒤 멈춥니다.

```bash
docker run -d --rm --name spiffe-token-reuse --network spiffe_default \
  -v "$PWD/spire/shop/agent.conf":/c.conf:ro -v "$PWD/bootstrap":/bootstrap:ro \
  --tmpfs /opt/spire/data --tmpfs /run/spire/sockets \
  ghcr.io/spiffe/spire-agent:1.16.0 -config /c.conf >/dev/null
sleep 30
docker compose logs shop-server --no-log-prefix --since 40s | grep 'join token' | tail -1 | cut -c1-150
docker stop spiffe-token-reuse >/dev/null
```

```text
time="2026-12-01T23:50:57Z" level=error msg="Invalid argument: failed to attest: join token does not exist or has already been used"
```

join token은 한 번 쓰면 사라지므로, 유출된 token으로 두 번째 agent를 붙이는 공격은 막힙니다. 대신 정상 agent가 디스크를 잃으면 사람이 새 token을 발급해야 합니다. 클라우드나 Kubernetes의 node attestor는 노드가 스스로 증명할 수단이 있어 다시 attestation할 수 있습니다(`Can re-attest: true`).

## 부록. 실무에서 얻는 것

- TTL은 보안과 가용성의 trade-off이며 두 숫자를 함께 정합니다. "탈취된 SVID를 몇 분까지 허용할 수 있는가"와 "SPIRE Server를 몇 분까지 멈출 수 있는가"가 같은 값으로 묶입니다. SPIRE Server를 HA로 운영하거나 `availability_target`을 두는 이유입니다.
- 즉시 회수가 필요하면 SPIFFE 밖에서 처리합니다. 인가 계층에서 해당 SPIFFE ID를 차단하는 deny list, 연결 최대 수명 제한이 그 수단입니다.
- selector는 공격자가 바꿀 수 없는 속성을 하나 이상 포함해야 합니다. 플랫폼이 보장하는 속성(Kubernetes namespace와 ServiceAccount, 클라우드 instance ID 등)과 코드 무결성(이미지 digest, 서명 검증)을 함께 겁니다.

## 참고 문서

1. [SPIRE Agent의 availability target과 sync 설정](https://github.com/spiffe/spire/blob/v1.16.0/doc/spire_agent.md)
2. [SPIRE Docker workload attestor](https://github.com/spiffe/spire/blob/v1.16.0/doc/plugin_agent_workloadattestor_docker.md)
