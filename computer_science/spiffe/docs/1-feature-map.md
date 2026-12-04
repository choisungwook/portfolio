# 1. SPIFFE가 무엇이고 무엇을 해결하는가

## 이 시나리오의 목표

| 항목 | 내용 |
|---|---|
| 기능 | 서비스끼리 비밀값 없이 서로의 신원을 증명하는 workload identity |
| 쓰는 도구 | SPIFFE 명세, SPIRE 1.16.0(구현체) |
| 입력 | 없음. 개념과 전체 지도만 다룹니다 |
| 작업 | 1. 문제 정의 2. 용어 3. 대안 비교 4. 기능 지도와 읽는 순서 |
| 달성할 것 | 이후 시나리오에서 실행할 명령이 전체 그림의 어디에 해당하는지 압니다 |

## 사람에게는 로그인이 있지만 서비스에는 없다

사람은 SSO로 로그인하고, 회사는 IdP(Identity Provider)에서 그 사람이 누구인지 확인합니다. 서비스는 이런 장치가 없어서 오랫동안 세 가지 방법에 기댔습니다. 같은 네트워크 대역이면 믿는 IP 기반 신뢰, 설정 파일이나 환경 변수에 넣은 API key와 DB password, 그리고 사람이 발급해 1년씩 쓰는 TLS 인증서입니다.

세 방법은 모두 같은 곳에서 깨집니다. IP는 컨테이너가 다시 뜰 때마다 바뀌고, 같은 대역에 들어온 공격자를 구별하지 못합니다. API key는 누가 가지고 있든 같은 권한을 주므로 유출되면 회수할 때까지 쓸 수 있습니다. 1년짜리 인증서는 만료 직전에 사람이 교체하다 장애를 냅니다. 그리고 비밀값을 안전하게 보관하려고 Vault 같은 저장소를 두면, 이번에는 그 저장소에 접근하는 데 쓸 첫 번째 비밀값을 어디에 둘지가 다시 문제가 됩니다. 이것을 **secret zero 문제**라고 부릅니다.

SPIFFE(Secure Production Identity Framework For Everyone)는 이 문제를 "서비스가 무엇을 아는가"가 아니라 "서비스가 어디서 어떻게 실행되고 있는가"로 신원을 정하는 방식으로 풉니다. 노드의 agent가 호출한 프로세스를 커널과 컨테이너 런타임에게 물어 확인하고(attestation), 확인된 프로세스에게만 수명이 짧은 신원 문서(SVID)를 줍니다. workload는 처음부터 아무 비밀값도 들고 있지 않으므로 secret zero가 생기지 않습니다.

### SPIFFE와 SPIRE의 경계

SPIFFE는 명세이고 SPIRE(SPIFFE Runtime Environment)는 그 명세의 참조 구현입니다. 둘 다 CNCF graduated 프로젝트입니다. 명세가 정하는 것과 정하지 않는 것을 구분해 두면 다른 구현체(Istio, Consul 등)를 볼 때도 헷갈리지 않습니다.

| SPIFFE 명세가 정하는 것 | SPIFFE 명세가 정하지 않는 것 |
|---|---|
| SPIFFE ID 형식(`spiffe://<trust domain>/<path>`) | workload를 무엇으로 확인할지(attestation 방법) |
| X.509-SVID, JWT-SVID 형식과 검증 규칙 | registration entry 같은 관리 모델 |
| Workload API(workload가 SVID를 받는 gRPC 인터페이스) | CA 키 보관 방법, 데이터베이스 |
| trust bundle 형식과 federation | 인가 정책. "누가 무엇을 할 수 있는가"는 애플리케이션 몫입니다 |

마지막 줄이 가장 자주 오해되는 경계입니다. SPIFFE는 인증(authentication)만 합니다. `order`가 `payment`를 호출해도 되는지는 [4번 시나리오](4-mtls-rotation.md)처럼 서버 코드가 SPIFFE ID를 보고 직접 정합니다.

명세의 성숙도도 다릅니다. SPIFFE ID, X.509-SVID, JWT-SVID, Workload API, federation은 Stable이고, IETF WIMSE 토큰을 따르는 WIT-SVID와 다른 workload 대신 SVID를 받는 Broker API는 Incubating입니다[^stability]. 이 핸즈온은 Stable 범위만 실습합니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
|---|---|---|
| trust domain | 같은 CA를 신뢰하는 범위. SPIFFE ID의 host 부분입니다 | `shop.test`, `bank.test` |
| SPIFFE ID | workload를 가리키는 URI. 쿼리, fragment, port를 가질 수 없습니다 | `spiffe://shop.test/order` |
| SVID | SPIFFE ID를 담은 검증 가능한 문서. X.509 인증서 또는 JWT입니다 | `order`가 받는 60초짜리 X.509 인증서 |
| trust bundle | 한 trust domain의 SVID를 검증하는 데 쓰는 공개 키 묶음 | `shop-server`의 CA 인증서와 JWT 서명 키 |
| node attestation | agent가 서버에게 자신이 실행 중인 노드를 증명하는 과정 | join token |
| workload attestation | agent가 Workload API를 호출한 프로세스가 누구인지 확인하는 과정 | Docker label `app=order` |
| selector | attestation이 만들어 내는 속성 하나 | `docker:label:app:order` |
| registration entry | "이 selector를 가진 workload에게 이 SPIFFE ID를 준다"는 서버의 규칙 | `order` entry |
| federation | 다른 trust domain의 bundle을 받아 서로의 SVID를 검증하는 것 | `shop.test`와 `bank.test` |

## 대안 비교

같은 문제를 푸는 다른 방법과 비교하면 SPIFFE가 맡는 범위가 보입니다.

| 방식 | 신원의 근거 | 수명과 교체 | 잘 맞는 상황 | 한계 |
|---|---|---|---|---|
| 정적 API key, password | 값을 아는 것 | 사람이 교체 | 외부 SaaS 호출 | 유출되면 회수할 때까지 유효. secret zero |
| 사람이 발급한 TLS 인증서 | 사설 CA 서명 | 보통 1년, 수동 교체 | 서비스 수가 적고 바뀌지 않을 때 | 교체 누락 장애, CN 기반 인가 |
| Kubernetes ServiceAccount token | kubelet이 아는 Pod | 시간 단위, 자동 | 한 클러스터 안 | 클러스터 밖, VM, 다른 클러스터와 섞이면 신원 체계가 갈라짐 |
| 클라우드 IAM role(IRSA, Pod Identity 등) | 클라우드 메타데이터 | 자동 | 그 클라우드 API 호출 | 서비스끼리의 인증이나 다른 클라우드에는 쓰지 못함 |
| Service mesh(Istio 등) | 내부적으로 SPIFFE ID를 씀 | 자동 | mesh 안 트래픽 | mesh 밖 workload, 애플리케이션이 직접 ID를 보는 경우 |
| SPIFFE/SPIRE | 노드와 프로세스 attestation | 분 단위, 자동 | 플랫폼이 섞인 환경 전체에 같은 신원 체계 | 서버와 agent를 운영해야 함 |

Istio도 Pod에 `spiffe://cluster.local/ns/<namespace>/sa/<service account>` 형식의 ID를 줍니다. 그래서 SPIFFE를 따로 쓰는 이유는 대개 "mesh 밖까지 같은 신원 체계를 넓히고 싶다"는 데서 나옵니다. VM, 배치 작업, 다른 클라우드의 서비스가 같은 trust domain 또는 federation으로 묶이면 각 서비스는 상대가 어디서 돌든 같은 방법으로 검증합니다.

## 기능 지도

아래 그림은 SPIRE 구성 요소 사이의 흐름과, 각 흐름을 어느 시나리오에서 실습하는지를 나타냅니다.

```mermaid
flowchart LR
  subgraph shop["trust domain shop.test"]
    SS["SPIRE Server<br/>CA, registration entry"]
    SA["SPIRE Agent<br/>Workload API"]
    O["order"]
    P["payment"]
  end
  subgraph bank["trust domain bank.test"]
    BS["SPIRE Server"]
    BA["SPIRE Agent"]
    L["ledger"]
  end
  SA -- "2. node attestation<br/>(join token)" --> SS
  O -- "2. workload attestation<br/>(Docker label)" --> SA
  SA -- "3. X.509-SVID, JWT-SVID" --> O
  O -- "4. mTLS, SPIFFE ID 인가<br/>5. JWT-SVID" --> P
  SS <-- "6. trust bundle 교환" --> BS
  BA --> L
  O -- "6. federation mTLS" --> L
```

| 시나리오 | 기능 | 쓰는 도구 | 확인하는 것 |
|---|---|---|---|
| [setup](setup.md) | 환경 | Docker Compose | 서버 2개, workload 4개 기동 |
| [2](2-attestation.md) | node, workload attestation | join token, Docker workload attestor | 등록된 컨테이너만 SVID를 받고 나머지는 `PermissionDenied` |
| [3](3-svid.md) | SVID와 trust bundle의 구조 | `spire-agent api fetch`, openssl | URI SAN 하나, 70초 유효기간, CA의 SPIFFE ID |
| [4](4-mtls-rotation.md) | mTLS 인가와 자동 교체 | go-spiffe `tlsconfig` | 허용 목록 밖 ID 거부, 재시작 없이 30초마다 인증서 교체 |
| [5](5-jwt-svid.md) | JWT-SVID | go-spiffe `jwtsvid` | audience 검증, bearer token 재사용 |
| [6](6-federation.md) | federation | `bundle set`, `-federatesWith` | 두 trust domain 사이의 mTLS가 열리는 조건 |
| [7](7-limits.md) | 한계와 실패 | 모든 도구 | 탈취한 SVID, label 위조, entry 삭제, 서버 장애 |

## 부록. 실무에서 얻는 것

SPIFFE를 도입할지 판단할 때는 "비밀값을 없앨 수 있는가"보다 "attestation을 무엇으로 할 수 있는가"를 먼저 따져야 합니다. 이 실습의 Docker label처럼 약한 근거로 attestation하면 SVID가 짧아도 신원 자체를 위조할 수 있습니다([7번 시나리오](7-limits.md)). Kubernetes라면 ServiceAccount와 namespace, AWS라면 인스턴스 identity document처럼 공격자가 바꾸기 어려운 속성을 selector로 고를 수 있는 환경일수록 효과가 큽니다.

또 하나는 운영 대상이 늘어난다는 점입니다. SPIRE Server가 내려가면 SVID 갱신이 멈추고, TTL이 지나면 서비스 사이의 통신이 끊깁니다([7번 시나리오](7-limits.md)). 서비스가 몇 개뿐이고 한 플랫폼 안에 있다면 Kubernetes ServiceAccount token이나 service mesh가 더 단순한 선택일 수 있습니다.

## 참고 문서

1. [SPIFFE 명세 저장소(standards)](https://github.com/spiffe/spiffe/tree/main/standards)
2. [SPIRE 1.16.0 Server 문서](https://github.com/spiffe/spire/blob/v1.16.0/doc/spire_server.md)
3. [SPIRE 1.16.0 Agent 문서](https://github.com/spiffe/spire/blob/v1.16.0/doc/spire_agent.md)
4. 같은 저장소의 [mTLS 실습](../../mTLS/)과 [IAM Roles Anywhere](../../../aws/iam/roles-anywhere/)

[^stability]: 각 명세 문서 맨 위의 `Stability` 표시 기준(2026-12-02 확인). 단계 정의는 명세 저장소의 `standards/STABILITY.md`에 있습니다.
