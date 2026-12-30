# 2. OAuth, OIDC, JWT, SigV4가 맡는 자리

이름이 많아 헷갈리지만 서로 경쟁하는 기술이 아닙니다. 다섯 단계 가운데 맡는 자리가 다릅니다. 모두 공개된 표준이거나 AWS가 규격을 공개한 방식이라, 직접 발명할 부분은 없습니다. 직접 만들면 표준이 이미 막아 둔 공격을 다시 열게 됩니다.

## 한눈에 구분하기

| 이름 | 종류 | 맡는 자리 | 한 줄 설명 | 규격 |
| --- | --- | --- | --- | --- |
| IdP | 역할 | 신원 증명 | 로그인이나 실행 환경을 확인하고 증명서를 내주는 서버 | |
| OIDC | 프로토콜 | 신원 증명 | "누구인가"를 ID token으로 알려 주는 OAuth 2.0의 확장 | [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html) |
| SAML | 프로토콜 | 신원 증명 | 같은 일을 XML 문서로 하는 기업 SSO 표준 | OASIS SAML 2.0 |
| OAuth 2.0 | 프레임워크 | 단기 발급 | "무엇을 해도 되는가"를 access token으로 위임 | [RFC 6749](https://www.rfc-editor.org/rfc/rfc6749) |
| Token Exchange | OAuth 확장 | 검증, 발급 | 가진 토큰을 다른 토큰으로 교환 | [RFC 8693](https://www.rfc-editor.org/rfc/rfc8693) |
| STS | AWS 서비스 | 검증, 발급 | 증명서를 받아 임시 자격증명을 내주는 토큰 발급자 | [AWS STS API](https://docs.aws.amazon.com/STS/latest/APIReference/welcome.html) |
| JWT | 형식 | 증명서의 모양 | 서명된 JSON. 프로토콜이 아닙니다 | [RFC 7519](https://www.rfc-editor.org/rfc/rfc7519) |
| Bearer | 사용 방식 | 사용 | 토큰을 그대로 보냄. 가진 사람이 곧 주인 | [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750) |
| DPoP, mTLS | 사용 방식 | 사용 | 토큰을 특정 키에 묶어 훔친 토큰만으로는 못 쓰게 함 | [RFC 9449](https://www.rfc-editor.org/rfc/rfc9449), [RFC 8705](https://www.rfc-editor.org/rfc/rfc8705) |
| SigV4 | 서명 방식 | 사용 | 비밀 키로 요청 내용에 서명 | [AWS SigV4](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv) |

## OAuth는 허락, OIDC는 신원입니다

OAuth의 access token은 "이 토큰을 가진 앱은 사진을 읽어도 된다"는 허락입니다. 로그인한 사람이 누구인지는 약속하지 않습니다. OIDC는 여기에 ID token을 더해 "이 사람은 누구이고, 이 증명서는 어느 앱에게 준 것인가"를 알려 줍니다.

GitHub Actions에서 AWS로 갈 때 쓰는 것은 ID token입니다. AWS가 알고 싶은 것은 "어느 레포의 어느 브랜치에서 온 job인가"라는 신원이고, 무엇을 해도 되는지는 IAM Role이 정하기 때문입니다.

ID token에서 검증자가 확인하는 claim입니다.

| claim | 뜻 | 확인하지 않으면 |
| --- | --- | --- |
| `iss` | 누가 발급했나 | 공격자가 세운 IdP의 증명서를 받아들입니다 |
| `aud` | 누구에게 보여 주려고 발급했나 | 다른 서비스용 증명서를 가져와도 통과합니다 |
| `sub` | 누구인가 | 같은 IdP를 쓰는 남이 통과합니다 |
| `exp` | 언제까지인가 | 옛 증명서가 계속 통과합니다 |

서명은 공개 키로 검증합니다. 검증자는 IdP의 `/.well-known/openid-configuration`에서 공개 키(JWKS) 위치를 찾습니다. IdP와 검증자가 비밀을 나눠 가질 필요가 없어서, AWS에 GitHub 비밀번호를 등록하지 않아도 됩니다.

## OAuth에서 토큰을 받는 방법은 상황이 정합니다

| 상황 | grant | 예 | 주의 |
| --- | --- | --- | --- |
| 사람이 있고 브라우저가 열림 | Authorization Code + PKCE | `aws login`, 웹 로그인 | 공개 클라이언트는 PKCE 필수 |
| 사람은 있지만 그 기기에 브라우저가 없음 | [Device Authorization](https://www.rfc-editor.org/rfc/rfc8628) | TV 앱, 원격 서버의 CLI | 남이 보낸 코드를 입력하게 하는 피싱에 약함 |
| 사람 없이 서버끼리 | Client Credentials | 백엔드 간 호출 | `client_secret`이 새 영구 비밀이 됨. 개인 키 서명이나 mTLS를 검토 |
| 이미 가진 증명서를 바꿈 | Token Exchange, [JWT Bearer](https://www.rfc-editor.org/rfc/rfc7523) | 워크로드 ID 연동 | 신뢰 조건을 좁게 |
| 만료된 토큰을 갱신 | Refresh Token | 로그인 유지 | 오래 사는 토큰이라 가장 조심해서 보관 |

[RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html)은 두 방식을 피하라고 정했습니다. 앱이 비밀번호를 직접 받는 Password grant는 금지이고, 토큰을 URL로 돌려주는 Implicit grant는 쓰지 않는 것이 원칙입니다.

PKCE는 로그인을 시작한 프로그램과 code를 내는 프로그램이 같은지 확인합니다. 시작할 때 난수의 해시를 보내고, code를 토큰으로 바꿀 때 난수 원본을 냅니다. code를 가로챈 사람은 원본을 모릅니다.

AWS STS의 `AssumeRoleWithWebIdentity`는 Token Exchange와 하는 일이 같지만 RFC 8693을 구현한 API는 아닙니다. 요청 형식과 결과가 AWS 고유입니다. GitHub App도 JWT로 신원을 증명하지만 GitHub 고유 API로 토큰을 받습니다.

## SigV4는 토큰이 아니라 요청 서명입니다

SigV4는 단기 토큰의 한 종류가 아닙니다. 받은 키를 **사용하는 방법**입니다. 영구 키로도 서명하고 임시 자격증명으로도 서명합니다.

![SigV4 화면: 클라이언트가 요청에 서명하고 AWS가 같은 계산으로 비교하는 흐름](../imgs/sigv4.png)

클라이언트가 비밀 키를 보내지 않고 요청을 증명하는 흐름입니다.

```mermaid
sequenceDiagram
  participant C as 클라이언트
  participant A as AWS API
  C->>C: 비밀 키 + 날짜 + 리전 + 서비스로 서명 키 유도
  C->>C: 메서드, 경로, 헤더, 본문 해시, 시각에 서명
  C->>A: 요청 + 키 ID + 서명 + 세션 토큰
  A->>A: 키 ID로 비밀 키를 찾아 같은 계산을 다시 실행
  A-->>C: 서명이 같고 5분 이내면 통과
```

| | 단기 토큰 | SigV4 |
| --- | --- | --- |
| 답하는 질문 | 이 자격증명을 언제까지 쓸 수 있나 | 이 요청을 키의 주인이 만들었고 도중에 바뀌지 않았나 |
| 시간 제한 | 자격증명의 만료 시각 | 대부분 요청 시각에서 5분 |
| 네트워크로 비밀이 지나가나 | Bearer는 지나감 | 비밀 키는 지나가지 않음 |
| 훔친 뒤 | 만료되면 끝 | 비밀 키를 훔치면 막지 못함 |

두 시간 제한을 섞지 않아야 합니다. 5분은 **요청 하나**의 유효 시간이고 자격증명의 수명이 아닙니다. 임시 자격증명은 `ASIA`로 시작하는 키 ID, 비밀 키, 세션 토큰이 한 벌이고, 서명할 때 세션 토큰을 `X-Amz-Security-Token`으로 함께 보냅니다. 액세스 키를 쓰던 코드에 키 두 값만 옮기면 이 세션 토큰이 빠져서 실패합니다.

SigV4만 쓰고 영구 키를 그대로 두면 전송 구간은 안전하지만 키 유출에는 무방비입니다. 둘은 함께 써야 하고, AWS CLI와 SDK는 이미 그렇게 합니다.

## 비밀번호 대신 실행 환경으로 증명하기

사람이 없는 프로그램은 실행 환경이 신원을 보증합니다. EC2 instance profile, EKS Pod Identity, GitHub Actions OIDC가 여기에 듭니다. 특정 클라우드에 묶이지 않는 표준은 [SPIFFE](../../../computer_science/spiffe/)이고, AWS 밖의 서버가 인증서로 임시 자격증명을 받는 방법은 [IAM Roles Anywhere](../../../aws/iam/roles-anywhere/)에서 다룹니다.

## 참고 문서

1. [RFC 9700: Best Current Practice for OAuth 2.0 Security](https://www.rfc-editor.org/rfc/rfc9700.html)
2. [AWS Signature Version 4 for API requests](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv)
3. [Create a signed AWS API request](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html)
4. [OAuth 핸즈온](../../../computer_science/oauth/)
