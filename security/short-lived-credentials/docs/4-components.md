# 4. 필요한 컴포넌트, 인프라, 주의사항

관리형 서비스를 쓰면 새로 띄울 서버는 없습니다. 만들 것은 "누구를 믿을지" 적은 설정입니다. IdP를 직접 운영하는 순간부터 인프라가 필요합니다.

## 컴포넌트 다섯 개

| 컴포넌트 | 하는 일 | AWS, GitHub에서 | 로컬 실습에서 |
| --- | --- | --- | --- |
| IdP | 신원을 확인하고 증명서에 서명 | GitHub OIDC, AWS Sign-In, Okta, Entra ID | [`lab/idp.py`](../lab/idp.py) |
| 공개 키 배포 (JWKS) | 검증자에게 공개 키 제공 | `token.actions.githubusercontent.com` | `/jwks` |
| 신뢰 정책 | 어떤 신원을 믿을지 조건으로 기록 | IAM OIDC provider, Role 신뢰 정책 | [`TRUST_POLICY`](../lab/sts.py) |
| 토큰 발급자 | 검증하고 권한과 수명을 줄여 발급 | AWS STS, GitHub API | [`lab/sts.py`](../lab/sts.py) |
| 리소스 서버와 감사 로그 | 요청마다 검증하고 기록 | AWS API와 CloudTrail, GitHub audit log | [`lab/api.py`](../lab/api.py) |

## 방식별로 만들 것

| 방식 | 만들 것 | 서버 |
| --- | --- | --- |
| `aws login` | IAM 사용자나 Role에 `SignInLocalDevelopmentAccess` 연결, MFA | 없음 |
| `GITHUB_TOKEN` | workflow의 `permissions` | 없음 |
| Actions OIDC | IAM OIDC provider 1개, 용도별 IAM Role, 신뢰 정책 | 없음 |
| GitHub App | App 등록, 대상 조직에 설치, 개인 키 보관소. workload federation을 쓰면 보관소 대신 신뢰 정책 | 없음. 직접 토큰을 발급하는 서비스를 만들면 필요 |
| CodeBuild 연결 | CodeConnections 연결, service role 권한 | 없음 |
| 사내 IdP | IdP, 서명 키 관리, JWKS 공개 endpoint, 시계 동기화, 백업 | 필요 |

사내 IdP를 AWS와 연동하면 STS가 IdP의 discovery와 JWKS 주소에 접근할 수 있어야 합니다. 외부에 열 수 없는 폐쇄망이라면 [IAM Roles Anywhere](../../../aws/iam/roles-anywhere/docs/1-concept.md)를 비교해 봅니다.

## 직접 만들지 않을 것

| 만들고 싶은 유혹 | 대신 쓸 것 | 이유 |
| --- | --- | --- |
| JWT 서명과 검증 코드 | 검증된 JWT 라이브러리 | 알고리즘 바꿔치기, `aud` 누락 같은 실수가 반복됨 |
| 자체 토큰 형식 | OAuth, OIDC | 만료, 대상, 재사용 방지를 처음부터 다시 설계하게 됨 |
| SigV4 서명 코드 | AWS SDK | 정규화 규칙이 까다로움 |
| 토큰 갱신 코드 | SDK credential provider, 공식 action | 만료 직전 경쟁 상태와 재시도를 이미 처리함 |

`lab/`의 서버는 원리를 로그로 보려고 만든 것입니다. 운영에 쓰지 않습니다.

## 주의사항

### 검증 조건이 넓으면 남이 토큰을 받습니다

GitHub Actions의 IdP는 전 세계 레포가 함께 씁니다. Role 신뢰 정책에서 `aud`만 확인하면 아무 레포나 조건을 만족합니다. `sub`에 레포와 브랜치 또는 environment까지 적고, `repo:my-org/*` 같은 와일드카드는 조직 전체에 권한을 준다는 뜻으로 읽습니다.

### pull request에서 토큰을 주지 않습니다

`pull_request_target`은 base 레포의 권한과 secret으로 실행됩니다. 여기서 PR의 코드를 checkout해 실행하면 외부 기여자의 코드가 그 권한을 씁니다. 배포 Role의 `sub`는 `main` 브랜치나 승인이 걸린 environment로 제한합니다.

### 남은 영구 비밀을 목록으로 만듭니다

- GitHub App 개인 키는 만료가 없습니다. 레포마다 복사하지 않고 secret manager나 KMS에 두고, 교체 절차를 정합니다. Actions에서만 쓰는 App이면 [workload federation](3-services.md#actions에서는-개인-키도-없앨-수-있습니다)을 검토합니다.
- refresh token과 로그인 캐시는 단기 토큰을 새로 받는 열쇠입니다. `~/.aws/login/cache`를 백업이나 dotfiles 저장소에 넣지 않습니다.
- CI runner는 토큰을 받을 수 있는 자리입니다. self-hosted 러너는 job마다 새로 만드는 구성을 검토합니다.

### 수명은 작업 시간에 맞춥니다

10분짜리 배포에 12시간짜리 세션을 주지 않습니다. 반대로 작업보다 짧으면 중간에 `ExpiredToken`이 납니다. 오래 도는 프로그램은 토큰을 환경 변수에 복사하지 말고 SDK가 갱신하게 둡니다.

### 급할 때 끊는 방법을 미리 확인합니다

| 대상 | 끊는 방법 | 주의 |
| --- | --- | --- |
| IAM Role 세션 | 콘솔의 **Revoke active sessions** | 그 Role의 기존 세션이 모두 끊깁니다. 새로 받는 세션은 막지 않으므로 신뢰 정책도 고칩니다 |
| `aws login` 세션 | Sign-In 세션 폐기 | 반영에 최대 1시간. IdP에서 사용자를 비활성화해도 끊기지 않습니다 |
| GitHub App | 개인 키 삭제, 설치 중지 | 개인 키가 샜으면 새 키를 만든 뒤 옛 키를 지웁니다 |
| `GITHUB_TOKEN` | job 취소 | job이 끝나면 만료됩니다 |

### 토큰을 로그에 남기지 않습니다

ID token을 확인하려고 전체를 출력하면 그 로그를 읽은 사람이 만료 전에 쓸 수 있습니다. claim만 꺼내 출력합니다. [workflow 예시](../examples/oidc-claims.yml)가 그렇게 합니다.

## 전환 순서

1. **목록 만들기.** IAM credential report로 액세스 키와 마지막 사용일을 뽑고, 레포와 조직 secret에서 AWS 키와 PAT를 찾습니다.
2. **안 쓰는 키 비활성화.** 삭제하지 않고 비활성화한 뒤 며칠 지켜봅니다. 문제가 생기면 되돌릴 수 있습니다.
3. **CI부터 전환.** 레포 secret의 AWS 키를 OIDC로 바꿉니다. 여러 사람이 접근하는 자리라 효과가 큽니다.
4. **개발자 PC 전환.** `aws login`이나 `aws sso login`으로 바꾸고 `~/.aws/credentials`의 키를 지웁니다.
5. **레포 간 PAT를 GitHub App으로 전환.**
6. **재발 막기.** SCP로 `iam:CreateAccessKey`를 막고 예외만 허용합니다.

## 참고 문서

1. [Revoke IAM role temporary security credentials](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_revoke-sessions.html)
2. [Extend AWS Sign-In duration up to 90 days](https://aws.amazon.com/blogs/security/extend-aws-sign-in-duration-up-to-90-days-for-aws-cli-sdk-and-mcp/)
3. [RFC 9700: Best Current Practice for OAuth 2.0 Security](https://www.rfc-editor.org/rfc/rfc9700.html)
