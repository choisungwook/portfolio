# 3. SVID와 trust bundle의 구조

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | X.509-SVID와 trust bundle |
| 쓰는 도구 | `spire-agent api fetch x509 -write`, openssl |
| 입력 | [2번 시나리오](2-attestation.md)에서 SVID를 받은 `order` |
| 작업 | 1. SVID 파일로 저장 2. leaf 인증서 필드 확인 3. bundle 인증서 확인 |
| 달성할 것 | 일반 TLS 인증서와 X.509-SVID가 어디서 다른지 필드 단위로 설명합니다 |

## X.509-SVID는 규칙이 더해진 평범한 인증서다

X.509-SVID는 새 형식이 아니라 기존 TLS 인증서에 몇 가지 제약을 더한 것입니다. 그래서 TLS를 지원하는 모든 라이브러리와 프록시가 그대로 받아들입니다. 다른 점은 신원을 어디에 쓰느냐입니다. 일반 인증서는 Subject의 CN이나 DNS SAN에 호스트 이름을 넣지만, X.509-SVID는 SPIFFE ID를 **URI SAN에 정확히 하나** 넣습니다. 명세는 URI SAN이 둘 이상인 인증서를 검증자가 거부해야 한다고 정합니다[^x509]. 하나의 인증서가 여러 신원을 가지면 감사와 인가 판단이 모호해지기 때문입니다.

trust bundle은 같은 trust domain의 SVID를 검증할 때 쓰는 CA 인증서(와 JWT 서명 공개 키) 묶음입니다. workload는 Workload API에서 SVID와 함께 bundle을 받으므로, 별도로 CA 파일을 배포하지 않아도 상대 SVID를 검증할 수 있습니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| leaf SVID | workload에게 발급된 인증서. `CA:FALSE` | `svid.0.pem` |
| signing certificate | leaf에 서명한 CA 인증서. SPIFFE ID에 path가 없습니다 | `bundle.0.pem`, `URI:spiffe://shop.test` |
| URI SAN | Subject Alternative Name의 URI 항목 | `URI:spiffe://shop.test/order` |

## 실습

### 1. SVID와 bundle을 파일로 저장

`-write`는 Workload API에서 받은 내용을 PEM 파일로 저장합니다. 애플리케이션이 Workload API를 직접 부를 수 없을 때 spiffe-helper 같은 도구가 이 방식으로 파일을 갱신해 줍니다.

```bash
source lab.sh
on order sh -c "mkdir -p /tmp/s && spire-agent api fetch x509 -socketPath $SOCKET -write /tmp/s >/dev/null && ls -l /tmp/s"
```

```text
-rw-r--r--    1 root     root           757 Dec  1 23:37 bundle.0.pem
-rw-------    1 root     root           241 Dec  1 23:37 svid.0.key
-rw-r--r--    1 root     root           778 Dec  1 23:37 svid.0.pem
```

개인 키 `svid.0.key`는 workload 컨테이너 안에서 agent가 만들어 준 것으로, 서버나 다른 컨테이너로 전송되지 않습니다. 정확히는 agent가 키 쌍을 만들고 CSR(인증서 서명 요청)만 서버에 보내 서명받습니다.

### 2. leaf SVID 필드 확인

```bash
on order openssl x509 -in /tmp/s/svid.0.pem -noout -subject -issuer -dates \
  -ext subjectAltName,keyUsage,extendedKeyUsage,basicConstraints
```

```text
subject=C=US, O=SPIRE
issuer=C=US, O=SPIFFE, serialNumber=318175062320399563405900934494546359916
notBefore=Dec  1 23:37:12 2026 GMT
notAfter=Dec  1 23:38:22 2026 GMT
X509v3 Key Usage: critical
    Digital Signature, Key Encipherment, Key Agreement
X509v3 Extended Key Usage:
    TLS Web Server Authentication, TLS Web Client Authentication
X509v3 Basic Constraints: critical
    CA:FALSE
X509v3 Subject Alternative Name:
    URI:spiffe://shop.test/order
```

읽을 곳은 네 군데입니다.

- **Subject에는 신원이 없습니다.** `O=SPIRE`뿐이고 서비스 이름은 URI SAN에만 있습니다. CN으로 인가하던 기존 코드는 SVID를 받으면 모두 같은 주체로 보게 됩니다.
- **유효기간이 70초입니다.** entry의 TTL은 60초인데 `notBefore`가 발급 시각보다 10초 앞당겨져 있습니다. 서버와 workload 사이의 시계 오차로 갓 발급된 인증서가 "아직 유효하지 않음"으로 거부되는 것을 막는 여유입니다.
- **Extended Key Usage에 server와 client가 모두 있습니다.** 같은 SVID로 mTLS의 양쪽 역할을 모두 합니다. [4번 시나리오](4-mtls-rotation.md)의 `payment`는 서버로, `order`는 클라이언트로 이 인증서를 씁니다.
- **DNS SAN이 없습니다.** 그래서 일반 TLS 클라이언트(`curl` 등)는 호스트 이름 검증에 실패합니다. SPIFFE 클라이언트는 호스트 이름 대신 상대의 SPIFFE ID를 검증합니다.

### 3. trust bundle의 CA 인증서 확인

```bash
on order openssl x509 -in /tmp/s/bundle.0.pem -noout -subject -dates -ext subjectAltName,keyUsage
```

```text
subject=C=US, O=SPIFFE, serialNumber=318175062320399563405900934494546359916
notBefore=Dec  1 23:33:52 2026 GMT
notAfter=Dec  2 23:34:02 2026 GMT
X509v3 Key Usage: critical
    Certificate Sign, CRL Sign
X509v3 Subject Alternative Name:
    URI:spiffe://shop.test
```

CA도 자신의 SPIFFE ID를 가지며, path가 없는 `spiffe://shop.test`는 "trust domain 자체"를 뜻합니다. 유효기간 24시간은 [server.conf](../spire/shop/server.conf)의 `ca_ttl = "24h"`에서 나옵니다. SPIRE Server는 CA도 만료 전에 새 키로 교체하며, 새 CA를 먼저 bundle에 넣어 workload가 두 CA를 모두 믿는 기간을 둡니다. 이 실습은 24시간을 기다려야 해서 CA 교체를 관찰하지 않았습니다.

## 부록. 실무에서 얻는 것

- 기존 서비스에 SVID를 넣을 때 가장 먼저 깨지는 곳은 인가 코드입니다. CN이나 DNS 이름을 비교하던 코드는 URI SAN을 보도록 바꿔야 합니다.
- 짧은 TTL은 파일 기반 배포와 궁합이 나쁩니다. 60초짜리 인증서를 파일로 쓰면 애플리케이션이 30초마다 파일을 다시 읽어야 합니다. 가능하면 [4번 시나리오](4-mtls-rotation.md)처럼 Workload API를 직접 쓰는 SDK를 고르고, 그럴 수 없으면 TTL을 늘리거나 reload를 지원하는 프록시(Envoy SDS 등)를 앞에 둡니다.
- 운영 TTL은 SPIRE 기본값인 X.509-SVID 1시간, JWT-SVID 5분에서 시작하는 경우가 많습니다. 60초는 관찰을 위한 값입니다.

## 참고 문서

1. [X.509-SVID 명세](https://github.com/spiffe/spiffe/blob/main/standards/X509-SVID.md)
2. [SPIFFE Trust Domain and Bundle 명세](https://github.com/spiffe/spiffe/blob/main/standards/SPIFFE_Trust_Domain_and_Bundle.md)

[^x509]: X.509-SVID 명세 2장. "Validators encountering an SVID containing more than one URI SAN MUST reject the SVID."
