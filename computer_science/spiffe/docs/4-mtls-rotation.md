# 4. SPIFFE ID로 인가하는 mTLS와 자동 교체

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | X.509-SVID로 하는 mTLS, SPIFFE ID 허용 목록, 재시작 없는 인증서 교체 |
| 쓰는 도구 | go-spiffe v2.10.0 (`workloadapi.X509Source`, `tlsconfig`) |
| 입력 | [2번 시나리오](2-attestation.md)의 `order`, `payment` entry |
| 작업 | 1. `payment` 서버 기동 2. 정상 호출 3. 거부되는 경우 4가지 4. 교체 관찰 |
| 달성할 것 | 인증서 파일 없이 mTLS가 맺어지고, 허용 목록과 교체가 어디서 처리되는지 코드 줄로 짚습니다 |

## TLS 설정은 같고, 무엇을 검증하느냐가 다르다

일반적인 mTLS는 서버와 클라이언트가 인증서 파일을 읽고, 상대 인증서가 사설 CA에서 서명됐는지 확인한 뒤, CN이나 DNS 이름으로 상대를 판단합니다. SPIFFE의 mTLS도 TLS 핸드셰이크 자체는 똑같습니다. 달라지는 것은 세 가지입니다.

1. 인증서와 CA를 파일이 아니라 Workload API에서 받습니다. 그래서 배포할 파일이 없습니다.
2. 상대를 호스트 이름이 아니라 SPIFFE ID로 검증합니다. 클라이언트도 "내가 접속한 서버가 정말 `spiffe://shop.test/payment`인가"를 확인합니다.
3. 인증서가 바뀌면 SDK가 새 인증서를 받아 다음 핸드셰이크부터 씁니다. 프로세스를 재시작하거나 파일을 다시 읽지 않습니다.

go-spiffe에서는 이 세 가지가 각각 한 줄입니다.

| 역할 | 코드 | 하는 일 |
|---|---|---|
| SVID와 bundle 공급 | [`workloadapi.NewX509Source`](../workload/main.go#L164) | Workload API에 스트림을 열어 두고 새 SVID가 오면 메모리 값을 바꿈 |
| 서버 인가 | [`tlsconfig.MTLSServerConfig(..., AuthorizeOneOf(ids...))`](../workload/main.go#L72) | 클라이언트 인증서의 URI SAN이 허용 목록에 있어야 핸드셰이크 성공 |
| 클라이언트의 서버 검증 | [`tlsconfig.MTLSClientConfig(..., AuthorizeID(id))`](../workload/main.go#L97) | 서버 인증서의 SPIFFE ID가 기대값과 같아야 연결 |

교체를 관찰하려고 클라이언트는 [`DisableKeepAlives: true`](../workload/main.go#L100)로 요청마다 새 연결을 맺습니다. 이미 맺어진 TLS 연결은 핸드셰이크 이후 인증서를 다시 보지 않으므로, 연결을 재사용하면 교체가 로그에 드러나지 않습니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
|---|---|
| `payment` (`workload serve spiffe://shop.test/order`) | 9443 포트 mTLS 서버. `order`만 허용 |
| `order` (`workload call`, `poll`, `watch`) | 클라이언트. 서버가 `spiffe://shop.test/payment`인지 검증 |
| `intruder` | 거부되는 경우를 만드는 클라이언트 |
| `shop-agent` | 두 쪽에 SVID와 bundle 공급, 만료 전 갱신 |

## 흐름

`order`와 `payment`가 각자 agent에게 SVID를 받아 mTLS를 맺고, agent가 SVID를 교체하면 다음 연결부터 새 인증서가 쓰이는 흐름입니다.

```mermaid
sequenceDiagram
  participant O as order
  participant A as shop-agent
  participant P as payment
  O->>A: Workload API 스트림 연결
  P->>A: Workload API 스트림 연결
  A-->>O: SVID(serial 164de87b) + bundle
  A-->>P: SVID + bundle
  O->>P: TLS ClientHello
  P-->>O: 서버 SVID. order는 ID가 .../payment인지 검증
  O->>P: 클라이언트 SVID. payment는 ID가 허용 목록에 있는지 검증
  P-->>O: 200 hello spiffe://shop.test/order
  Note over A: 수명의 절반쯤 지나면 갱신
  A-->>O: 새 SVID(serial b1abc7bf)
  O->>P: 다음 연결부터 새 인증서
```

## 실습

### 1. `payment` mTLS 서버 기동

`payment` 안에서 서버를 백그라운드로 띄웁니다. 인자는 접속을 허용할 SPIFFE ID 목록입니다.

```bash
source lab.sh
docker compose exec -d payment sh -c 'workload serve spiffe://shop.test/order >/tmp/serve.log 2>&1'
```

### 2. `order`에서 정상 호출

```bash
on order workload call https://payment:9443 spiffe://shop.test/payment
```

```text
23:37:32 200 server=spiffe://shop.test/payment serial=a41ce69d body="hello spiffe://shop.test/order\n"
```

클라이언트는 서버가 `payment`임을, 서버는 클라이언트가 `order`임을 확인했습니다. 두 컨테이너 어디에도 인증서 파일이 없고, `serial`은 실행마다 달라집니다.

### 3. 거부되는 경우 4가지 확인

허용 목록이 실제로 지켜지는지 보려고 일부러 틀린 조건을 만듭니다. 마지막 경우를 위해 `intruder`에도 entry를 만듭니다.

```bash
on order workload call https://payment:9443 spiffe://shop.test/other
on intruder workload call https://payment:9443 spiffe://shop.test/payment
on intruder curl -sk -m 5 https://payment:9443; echo "exit=$?"
shop entry create -parentID spiffe://shop.test/node/docker-host \
  -spiffeID spiffe://shop.test/intruder -selector docker:label:app:intruder -x509SVIDTTL 60 >/dev/null
sleep 10
on intruder workload call https://payment:9443 spiffe://shop.test/payment
```

```text
23:37:32 Get "https://payment:9443": unexpected ID "spiffe://shop.test/payment"
23:37:42 context deadline exceeded
exit=56
23:37:54 Get "https://payment:9443": remote error: tls: bad certificate
```

서버 로그를 함께 보면 각 실패가 어느 쪽에서 났는지 알 수 있습니다.

```bash
on payment cat /tmp/serve.log
```

```text
23:37:30 serve :9443 allow=[spiffe://shop.test/order]
23:37:32 accepted spiffe://shop.test/order serial=94fb2b47
23:37:32 http: TLS handshake error from 172.21.0.2:49216: remote error: tls: bad certificate
23:37:42 http: TLS handshake error from 172.21.0.6:43066: tls: client didn't provide a certificate
23:37:54 http: TLS handshake error from 172.21.0.6:48484: unexpected ID "spiffe://shop.test/intruder"
```

| 경우 | 거부한 쪽 | 이유 |
|---|---|---|
| `order`가 `other`를 기대 | 클라이언트 | 서버 SVID가 `payment`라 기대와 다름. 서버를 사칭하는 상대에게 요청을 보내지 않음 |
| 미등록 `intruder` | 클라이언트 자신 | SVID를 받지 못해 연결 전에 10초 제한 시간 초과 |
| 인증서 없는 `curl` | 서버 | 클라이언트 인증서 없음 |
| 등록된 `intruder` | 서버 | 유효한 `shop.test` SVID지만 허용 목록 밖 |

마지막 줄이 중요합니다. `intruder`의 인증서는 같은 CA가 서명한 정상 SVID라서 CA 검증만 하는 서버라면 통과시켰을 것입니다. "우리 CA가 서명했다"는 인증일 뿐이고, 누구를 받아들일지는 서버가 SPIFFE ID로 따로 정해야 합니다.

### 4. 재시작 없는 교체 관찰

`watch`는 Workload API가 새 SVID를 보낼 때마다 한 줄씩 출력하고, `poll`은 5초마다 새 연결로 `payment`를 호출합니다. 둘을 100초 동안 동시에 돌립니다.

```bash
docker compose exec -d order sh -c 'timeout 100 workload watch >/tmp/watch.log 2>&1'
docker compose exec -d order sh -c 'timeout 100 workload poll https://payment:9443 spiffe://shop.test/payment >/tmp/poll.log 2>&1'
sleep 101
on order cat /tmp/watch.log
on payment tail -12 /tmp/serve.log
```

```text
23:37:55 update id=spiffe://shop.test/order serial=164de87b notAfter=23:38:46
23:38:15 update id=spiffe://shop.test/order serial=b1abc7bf notAfter=23:39:15
23:38:43 update id=spiffe://shop.test/order serial=d3527697 notAfter=23:39:43
23:39:07 update id=spiffe://shop.test/order serial=b9d795ce notAfter=23:40:07

23:38:10 accepted spiffe://shop.test/order serial=164de87b
23:38:15 accepted spiffe://shop.test/order serial=164de87b
23:38:20 accepted spiffe://shop.test/order serial=b1abc7bf
...
23:38:40 accepted spiffe://shop.test/order serial=b1abc7bf
23:38:45 accepted spiffe://shop.test/order serial=d3527697
...
23:39:10 accepted spiffe://shop.test/order serial=b9d795ce
```

`order`의 SVID는 23~30초 간격으로 바뀌었고, 매번 만료까지 30초쯤 남은 시점이었습니다. SPIRE agent는 기본적으로 SVID 수명의 절반이 지나면 갱신합니다. `payment` 서버가 받아들인 클라이언트 serial도 같은 시점에 바뀌었으며, 어느 요청도 실패하지 않았습니다. `poll.log`를 보면 `payment` 쪽 서버 인증서도 같은 방식으로 25~30초마다 바뀌었습니다. 애플리케이션은 이 과정에서 아무 코드도 실행하지 않았습니다.

## 부록. 실무에서 얻는 것

- 짧은 TTL의 비용은 교체 빈도가 아니라 서버 의존성입니다. 교체 자체는 공짜에 가깝지만, 갱신하지 못하면 TTL 뒤에 통신이 끊깁니다. 이 상황은 [7번 시나리오](7-limits.md#5-spire-server-장애)에서 재현합니다.
- 오래 유지되는 연결(gRPC 스트림, DB 커넥션 풀)은 핸드셰이크 이후 인증서를 다시 검사하지 않습니다. 만료된 SVID로 맺은 연결도 끊기 전까지 살아 있으므로, 신원 회수를 연결 수준에서도 강제하려면 연결 최대 수명을 TTL 이하로 둡니다.
- 허용 목록을 코드에 하드코딩하면 호출자가 늘 때마다 배포해야 합니다. 실무에서는 정책 엔진(OPA 등)이나 mesh의 authorization policy가 SPIFFE ID를 입력으로 받는 구성이 흔합니다.

## 참고 문서

1. [go-spiffe v2 `spiffetls/tlsconfig`](https://pkg.go.dev/github.com/spiffe/go-spiffe/v2/spiffetls/tlsconfig)
2. [go-spiffe v2 `workloadapi`](https://pkg.go.dev/github.com/spiffe/go-spiffe/v2/workloadapi)
3. [SPIRE Agent 문서](https://github.com/spiffe/spire/blob/v1.16.0/doc/spire_agent.md)
