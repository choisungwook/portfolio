# 5. JWT-SVID: TLS를 끝까지 이어갈 수 없을 때

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | JWT-SVID 발급과 audience 검증 |
| 쓰는 도구 | `spire-agent api fetch jwt`, go-spiffe `jwtsvid.ParseAndValidate` |
| 입력 | [2번 시나리오](2-attestation.md)의 `order`, `payment`, `intruder` |
| 작업 | 1. 검증 서버 기동 2. 토큰 발급과 디코드 3. 정상 호출 4. 다른 audience와 토큰 없음 5. 다른 컨테이너에서 재사용 |
| 달성할 것 | JWT-SVID가 X.509-SVID보다 약한 이유를 직접 재현하고, 언제 써야 하는지 판단합니다 |

## JWT-SVID가 필요한 이유와 대가

X.509-SVID는 TLS 연결 위에서만 신원을 증명합니다. 그런데 요청이 L7 로드밸런서나 API gateway를 지나면 TLS가 중간에서 끝나고, 뒤쪽 서비스는 원래 호출자의 인증서를 볼 수 없습니다. 메시지 큐를 거치는 비동기 호출도 마찬가지입니다. 이럴 때 요청 자체에 신원을 실어 보내는 것이 JWT-SVID입니다.

대가는 **bearer token**이라는 점입니다. X.509-SVID는 핸드셰이크에서 개인 키로 서명해야 하므로 인증서만 훔쳐서는 쓸 수 없지만, JWT-SVID는 문자열을 가진 사람이 누구든 그대로 제출할 수 있습니다. 명세가 `aud`(audience)와 `exp`(만료)를 필수로 정한 것은 이 위험을 줄이기 위해서입니다[^jwt]. 토큰은 지정한 수신자에게만, 짧은 시간 동안만 유효합니다. 그래도 그 수신자에게 그 시간 안에 다시 보내는 재사용은 막지 못합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| `sub` | 토큰 주인의 SPIFFE ID | `spiffe://shop.test/order` |
| `aud` | 토큰을 받아도 되는 수신자. 검증자는 자기가 목록에 없으면 거부해야 합니다 | `payment` |
| `exp` | 만료 시각. JWT-SVID 기본 TTL은 5분 | 발급 후 300초 |
| `kid` | 서명 키 ID. 검증자는 trust bundle에서 같은 `kid`의 공개 키를 찾습니다 | `uneg7ZWs...` |

## 흐름

`order`가 `payment`용 토큰을 받아 HTTP 헤더에 실어 보내고, `payment`는 자신의 bundle에 있는 공개 키로 검증합니다. 아래쪽은 같은 토큰을 다른 컨테이너가 재사용하는 경우입니다.

```mermaid
sequenceDiagram
  participant O as order
  participant A as shop-agent
  participant P as payment :9080
  participant I as intruder
  O->>A: FetchJWTSVID(audience=payment)
  A-->>O: JWT (sub=order, aud=payment, exp=+5m)
  O->>P: Authorization: Bearer JWT
  P->>P: 서명(kid), aud, exp 검증
  P-->>O: 200 hello spiffe://shop.test/order
  O--)I: 토큰 문자열 유출
  I->>P: 같은 Bearer JWT
  P-->>I: 200 hello spiffe://shop.test/order
```

## 실습

### 1. `payment`에 JWT 검증 서버 기동

[`serveJWT`](../workload/main.go#L130)는 `Authorization: Bearer` 헤더의 토큰을 [`jwtsvid.ParseAndValidate`](../workload/main.go#L143)로 검증합니다. 인자 `payment`는 이 서버가 받아들일 audience입니다.

```bash
source lab.sh
docker compose exec -d payment sh -c 'workload jwt-serve payment >/tmp/jwt.log 2>&1'
```

### 2. JWT-SVID 발급과 내용 확인

`order`에서 audience `payment`용 토큰을 받아 헤더와 payload를 디코드합니다. 토큰은 서명만 되어 있고 암호화되어 있지 않으므로 누구나 내용을 읽을 수 있습니다.

```bash
TOKEN=$(on order spire-agent api fetch jwt -audience payment -socketPath $SOCKET -output json \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["svids"][0]["svid"])')
echo $TOKEN | cut -d. -f1,2 | tr '.' '\n' | while read part; do
  python3 -c 'import base64,sys; s=sys.argv[1]; print(base64.urlsafe_b64decode(s+"="*(-len(s)%4)).decode())' $part
done
```

```text
{"alg":"ES256","kid":"uneg7ZWsvOTLvQkrSietNvugih026CcF","typ":"JWT"}
{"aud":["payment"],"exp":1796168678,"iat":1796168378,"sub":"spiffe://shop.test/order"}
```

`exp - iat`가 300초로, SPIRE의 JWT-SVID 기본 TTL 5분입니다. `kid`는 실행마다 달라집니다.

### 3. 정상 호출

```bash
on order curl -s -H "Authorization: Bearer $TOKEN" http://payment:9080
```

```text
hello spiffe://shop.test/order, expires in 4m59s
```

TLS 없이 평문 HTTP로 보냈는데도 서버는 호출자가 `order`임을 확인했습니다. 서명이 `shop.test` bundle의 JWT 키로 검증되고 `aud`에 `payment`가 있기 때문입니다.

### 4. 다른 audience의 토큰과 토큰 없는 요청 거부 확인

`order`가 `ledger`용으로 받은 토큰은 `payment`에서 쓸 수 없어야 합니다.

```bash
OTHER=$(on order spire-agent api fetch jwt -audience ledger -socketPath $SOCKET -output json \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["svids"][0]["svid"])')
on order curl -s -w '%{http_code}\n' -H "Authorization: Bearer $OTHER" http://payment:9080
on order curl -s -w '%{http_code}\n' http://payment:9080
```

```text
jwtsvid: expected audience in ["payment"] (audience=["ledger"])
401
no bearer token
401
```

audience 검증 덕분에 `ledger`가 받은 토큰을 악용해 `payment`를 호출하는 일은 막힙니다. 수신자 하나가 탈취되어도 그 토큰의 피해는 그 수신자 범위에 머뭅니다.

### 5. 다른 컨테이너에서 토큰 재사용

이번에는 `order`의 토큰 문자열을 `intruder`가 그대로 제출합니다.

```bash
on intruder curl -s -H "Authorization: Bearer $TOKEN" http://payment:9080
```

```text
hello spiffe://shop.test/order, expires in 4m59s
```

`intruder`는 `order`로 인정받았습니다. 서버는 토큰을 누가 보냈는지 알 방법이 없습니다. 같은 일을 X.509-SVID로 시도하면 개인 키가 없어서 핸드셰이크 단계에서 실패합니다(개인 키까지 훔친 경우는 [7번 시나리오](7-limits.md#1-탈취한-x509-svid-사용)).

## 부록. 실무에서 얻는 것

- 기본은 X.509-SVID로 하고, TLS가 중간에서 끊기는 구간에만 JWT-SVID를 씁니다. JWT-SVID를 쓸 때는 audience를 호출 대상마다 따로 두고 `aud`에 여러 값을 넣지 않습니다. 명세도 수신자가 여럿인 토큰은 한 수신자가 다른 수신자에게 재사용할 수 있다고 경고합니다.
- JWT-SVID는 OIDC 형식과 가깝습니다. SPIRE의 OIDC Discovery Provider로 bundle을 JWKS로 공개하면 AWS IAM, GCP 같은 클라우드가 JWT-SVID를 받아 임시 자격 증명으로 바꿔 줍니다. 이 실습에서는 다루지 않았습니다.
- 토큰 로그 노출에 주의합니다. 5분 동안은 문자열만으로 그 서비스를 사칭할 수 있으므로 액세스 로그에 `Authorization` 헤더를 남기지 않습니다.

## 참고 문서

1. [JWT-SVID 명세](https://github.com/spiffe/spiffe/blob/main/standards/JWT-SVID.md)
2. [go-spiffe v2 `svid/jwtsvid`](https://pkg.go.dev/github.com/spiffe/go-spiffe/v2/svid/jwtsvid)

[^jwt]: JWT-SVID 명세 3장과 7장. `aud`와 `exp`가 없는 토큰은 검증자가 거부해야 하며, 둘을 강제해도 재사용을 완전히 막지는 못한다고 적혀 있습니다.
