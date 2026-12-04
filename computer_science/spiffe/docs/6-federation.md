# 6. Federation: 다른 trust domain의 workload 믿기

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | SPIFFE federation(trust bundle 교환) |
| 쓰는 도구 | SPIRE bundle endpoint(`https_spiffe` profile), `spire-server bundle set`, entry의 `-federatesWith` |
| 입력 | `shop.test`의 `order`, `payment`와 `bank.test`의 `ledger` |
| 작업 | 1. `ledger` 등록과 서버 기동 2. federation 전 호출 3. bundle 교환 4. 한쪽 entry만 설정 5. 양쪽 entry 설정 |
| 달성할 것 | 다른 CA를 쓰는 두 조직의 서비스가 mTLS를 맺기까지 필요한 설정 세 가지를 실패 메시지로 구분합니다 |

## CA를 합치지 않고 서로를 믿는 방법

`shop.test`와 `bank.test`는 서로 다른 SPIRE Server와 CA를 씁니다. 회사가 다르거나, 같은 회사라도 클러스터나 리전마다 SPIRE를 따로 운영하는 상황입니다. 두 쪽 서비스가 통신하려면 한쪽 CA로 합치는 방법도 있지만, 그러면 한 CA가 모든 신원을 발급할 권한을 가지게 되고 장애 범위도 합쳐집니다.

federation은 CA를 합치지 않고 **상대의 trust bundle(공개 키)만 받아 둡니다.** `shop.test`의 workload는 여전히 `shop.test` CA가 발급한 SVID를 쓰고, `bank.test`의 SVID를 검증할 때만 받아 둔 `bank.test` bundle을 씁니다. SPIFFE ID에 trust domain이 들어 있으므로, 검증자는 상대 ID의 host 부분을 보고 어느 bundle로 검증할지 고릅니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| bundle endpoint | 자기 trust bundle을 HTTPS로 공개하는 SPIRE Server의 엔드포인트 | `https://bank-server:8443` |
| `https_spiffe` profile | bundle endpoint의 서버 인증서를 SPIFFE SVID로 검증하는 방식. 처음 한 번은 상대 bundle이 미리 있어야 합니다 | `endpoint_spiffe_id = "spiffe://bank.test/spire/server"` |
| `federatesWith` | entry 단위 설정. 이 workload에게 어느 외부 trust domain의 bundle을 내려줄지 정합니다 | `order` entry에 `bank.test` |
| SPIFFE bundle 형식 | JWKS 형식의 bundle. `use`가 `x509-svid`, `jwt-svid`인 키와 `spiffe_sequence`를 가집니다 | `bootstrap/bank.spiffe` |

### 설정이 세 군데에 나뉘는 이유

federation이 열리려면 서버, 그리고 양쪽 workload entry를 모두 설정해야 합니다. 번거롭지만 각 설정이 다른 질문에 답합니다.

| 설정 | 위치 | 답하는 질문 |
|---|---|---|
| `federates_with` + 첫 bundle | [server.conf](../spire/shop/server.conf) | 우리 서버가 상대 bundle을 받아 최신으로 유지할 것인가 |
| `order`의 `-federatesWith bank.test` | `shop-server` entry | `order`가 `bank.test` SVID를 검증할 수 있어야 하는가 |
| `ledger`의 `-federatesWith shop.test` | `bank-server` entry | `ledger`가 `shop.test` SVID를 검증할 수 있어야 하는가 |

entry 단위로 여는 덕분에 `shop.test` 안에서도 외부와 통신할 서비스만 `bank.test`를 믿게 할 수 있습니다. 이 실습의 `payment`는 끝까지 `bank.test`를 모릅니다.

## 흐름

두 서버가 bundle을 교환하고, 각 agent가 `federatesWith`가 있는 workload에게만 외부 bundle을 함께 내려주는 흐름입니다.

```mermaid
flowchart LR
  subgraph shop["shop.test"]
    SS["shop-server"] --> SA["shop-agent"]
    SA -- "SVID + shop, bank bundle" --> O["order<br/>federatesWith bank.test"]
    SA -- "SVID + shop bundle" --> P["payment"]
  end
  subgraph bank["bank.test"]
    BS["bank-server"] --> BA["bank-agent"]
    BA -- "SVID + bank, shop bundle" --> L["ledger<br/>federatesWith shop.test"]
  end
  SS <-- "bundle endpoint :8443<br/>(처음 한 번은 bundle set)" --> BS
  O -- "mTLS 성공" --> L
  P -. "mTLS 실패: bank bundle 없음" .-> L
```

## 실습

### 1. `ledger` 등록과 mTLS 서버 기동

`ledger`는 `bank-socket`을 마운트했으므로 `bank-agent`에게 SVID를 받습니다. 서버는 `spiffe://shop.test/order`만 허용합니다.

```bash
source lab.sh
bank entry create -parentID spiffe://bank.test/node/docker-host \
  -spiffeID spiffe://bank.test/ledger -selector docker:label:app:ledger >/dev/null
sleep 10
docker compose exec -d ledger sh -c 'workload serve spiffe://shop.test/order >/tmp/serve.log 2>&1'
```

### 2. federation 전 호출

```bash
on order workload call https://ledger:9443 spiffe://bank.test/ledger
```

```text
23:39:53 Get "https://ledger:9443": x509svid: could not get X509 bundle: x509bundle: no X.509 bundle for trust domain "bank.test"
```

`order`는 `ledger`의 인증서를 받았지만 `bank.test` CA를 몰라서 검증할 수 없습니다. 오류 메시지가 "서명이 틀렸다"가 아니라 "bundle이 없다"인 점을 기억해 둡니다.

### 3. 서버 사이의 첫 bundle 교환

두 서버의 `server.conf`에는 이미 서로의 bundle endpoint가 설정되어 있습니다. 그런데 서버 로그를 보면 기동 직후부터 갱신에 실패하고 있습니다.

```bash
docker compose logs shop-server --no-log-prefix | grep 'Error updating bundle' | head -1 | cut -c1-190
```

```text
time="2026-12-01T23:34:03Z" level=error msg="Error updating bundle" error="can't perform SPIFFE Authentication: local copy of bundle not found" subsystem_name=bundle_client
```

`https_spiffe` profile은 bundle endpoint의 서버 인증서를 상대 trust domain의 bundle로 검증합니다. 상대 bundle을 아직 하나도 갖고 있지 않으니 첫 접속을 검증할 수 없는 것입니다. 그래서 첫 bundle은 운영자가 다른 경로로 전달해야 합니다. 노드 attestation의 bootstrap bundle과 같은 구조입니다.

```bash
shop bundle show -format spiffe > bootstrap/shop.spiffe
bank bundle show -format spiffe > bootstrap/bank.spiffe
shop bundle set -format spiffe -id spiffe://bank.test < bootstrap/bank.spiffe
bank bundle set -format spiffe -id spiffe://shop.test < bootstrap/shop.spiffe
python3 -c 'import json; b=json.load(open("bootstrap/bank.spiffe")); print([(k["use"], k.get("kid")) for k in b["keys"]], b["spiffe_sequence"])'
```

```text
bundle set.
bundle set.
[('x509-svid', None), ('jwt-svid', 'wXxwU1QyvjYtXXONJiHQhGWjOrAolf8v')] 1
```

bundle 하나에 X.509 CA 키와 JWT 서명 키가 함께 들어 있습니다. 이후로는 서버가 bundle endpoint에서 주기적으로 받아 CA가 바뀌어도 따라갑니다.

```bash
sleep 10
docker compose logs shop-server --no-log-prefix --since 30s | grep 'Bundle refreshed' | tail -1 | cut -c1-140
```

```text
time="2026-12-01T23:40:03Z" level=info msg="Bundle refreshed" subsystem_name=bundle_client trust_domain=bank.test
```

### 4. 서버만 교환했을 때와 `order` entry만 설정했을 때

bundle 교환만으로는 아직 열리지 않습니다. 이어서 `order` entry에 `-federatesWith`를 더합니다. `entry update`는 바꾸지 않는 필드도 모두 다시 지정해야 합니다.

```bash
on order workload call https://ledger:9443 spiffe://bank.test/ledger
shop entry update -entryID $(entry_id shop spiffe://shop.test/order) \
  -parentID spiffe://shop.test/node/docker-host -spiffeID spiffe://shop.test/order \
  -selector docker:label:app:order -x509SVIDTTL 60 -federatesWith spiffe://bank.test >/dev/null
sleep 10
on order workload call https://ledger:9443 spiffe://bank.test/ledger
on ledger tail -1 /tmp/serve.log
```

```text
23:40:02 Get "https://ledger:9443": x509svid: could not get X509 bundle: x509bundle: no X.509 bundle for trust domain "bank.test"
23:40:12 Get "https://ledger:9443": remote error: tls: bad certificate
23:40:12 http: TLS handshake error from 172.21.0.2:48954: x509svid: could not verify leaf certificate: ... no X.509 bundle for trust domain "shop.test"
```

첫 줄은 서버가 bundle을 가졌어도 agent가 `order`에게 내려주지 않았다는 뜻입니다. 두 번째 줄부터는 실패 위치가 바뀌었습니다. `order`는 이제 `ledger`를 검증했지만, 반대로 `ledger`가 `shop.test`를 몰라서 `order`의 인증서를 거부했습니다.

### 5. 양쪽 entry 설정 후 호출

```bash
bank entry update -entryID $(entry_id bank spiffe://bank.test/ledger) \
  -parentID spiffe://bank.test/node/docker-host -spiffeID spiffe://bank.test/ledger \
  -selector docker:label:app:ledger -federatesWith spiffe://shop.test >/dev/null
sleep 10
on order workload call https://ledger:9443 spiffe://bank.test/ledger
on payment workload call https://ledger:9443 spiffe://bank.test/ledger
fetch order | tail -3
```

```text
23:40:22 200 server=spiffe://bank.test/ledger serial=c65654c8 body="hello spiffe://shop.test/order\n"
23:40:22 Get "https://ledger:9443": x509svid: could not get X509 bundle: x509bundle: no X.509 bundle for trust domain "bank.test"
[spiffe://bank.test] CA #1 Valid After: 2026-12-01 23:33:53 +0000 UTC
[spiffe://bank.test] CA #1 Valid Until: 2026-12-02 23:34:03 +0000 UTC
```

`order`는 `bank.test`의 `ledger`와 mTLS를 맺었고, Workload API 응답에 `[spiffe://bank.test]` bundle이 추가되었습니다. 같은 trust domain의 `payment`는 `federatesWith`가 없어서 여전히 `bank.test`를 모릅니다.

## 부록. 실무에서 얻는 것

- federation 장애는 대부분 "bundle 없음"으로 나타납니다. 오류가 클라이언트에서 났는지 서버에서 났는지, 어느 trust domain의 bundle이 없다고 하는지만 보면 세 설정 중 어느 것이 빠졌는지 바로 압니다.
- `https_spiffe` profile은 첫 bundle을 수동으로 넣어야 하는 대신 Web PKI에 의존하지 않습니다. 공개 인터넷에서 상대가 bundle endpoint를 공인 인증서로 열 수 있다면 `https_web` profile이 첫 교환을 자동으로 해 줍니다.
- federation은 "상대 trust domain이 발급한 신원을 믿는다"는 뜻이지 "상대 서비스 모두를 허용한다"는 뜻이 아닙니다. `ledger`처럼 허용 목록에 외부 SPIFFE ID를 명시해야 합니다. 상대 SPIRE Server가 탈취되면 그 trust domain의 어떤 ID든 위조될 수 있으므로, 허용 범위를 좁게 둡니다.

## 참고 문서

1. [SPIFFE Federation 명세](https://github.com/spiffe/spiffe/blob/main/standards/SPIFFE_Federation.md)
2. [SPIRE Server federation 설정](https://github.com/spiffe/spire/blob/v1.16.0/doc/spire_server.md)
