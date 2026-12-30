# 3. 서비스별 단기 토큰 시퀀스

[공통 원리](1-concept.md)의 다섯 단계를 서비스마다 채웁니다. 등장인물 이름은 달라도 순서는 같습니다. 같은 내용을 움직이는 화면으로 보려면 [시각화](../viz/index.html)를 브라우저로 엽니다.

## aws login: 액세스 키 파일을 브라우저 로그인으로

콘솔 로그인으로 터미널용 임시 자격증명을 받는 흐름입니다.

```mermaid
sequenceDiagram
  participant T as 터미널 (AWS CLI)
  participant B as 브라우저
  participant S as AWS Sign-In
  participant A as AWS API
  T->>B: 로그인 화면 열기 (PKCE 해시)
  B->>S: 콘솔 로그인, MFA
  S-->>T: 1회용 code
  T->>S: code + PKCE 원본
  S-->>T: 임시 자격증명 + refresh token
  T->>A: SigV4로 서명한 요청
  loop 약 15분마다
    T->>S: refresh token으로 갱신
    S-->>T: 새 임시 자격증명
  end
  Note over T,S: 세션이 끝나면 aws login 재실행. 기본 최대 12시간
```

- AWS CLI 2.32.0 이상과 `SignInLocalDevelopmentAccess` 관리형 정책이 필요합니다. root 사용자는 정책 없이도 되지만 일상 작업에 root를 쓰지 않습니다.
- IAM Identity Center를 쓰는 조직은 `aws sso login`이 맞습니다. 토큰 발급자가 Identity Center로 바뀔 뿐 흐름은 같습니다.
- 로그인 캐시는 `~/.aws/login/cache`에 남습니다. 이 디렉터리를 통째로 도둑맞으면 세션이 끝날 때까지 새 자격증명을 받을 수 있습니다. botocore 1.45.10의 구현을 보면 캐시에 refresh token과 DPoP 개인 키가 함께 들어 있습니다. DPoP가 refresh token만 샌 경우는 막아도 파일 전체가 샌 경우는 막지 못합니다.
- 2026년 12월 14일부터 관리자가 [세션을 최대 90일까지](https://aws.amazon.com/blogs/security/extend-aws-sign-in-duration-up-to-90-days-for-aws-cli-sdk-and-mcp/) 늘릴 수 있습니다. 늘린 만큼 캐시 유출의 피해 시간도 길어집니다.

## GITHUB_TOKEN: 같은 레포 안의 일

GitHub이 job마다 토큰을 만들고 job이 끝나면 만료시키는 흐름입니다.

```mermaid
sequenceDiagram
  participant G as GitHub
  participant J as Actions job
  participant R as 같은 레포
  participant O as 다른 비공개 레포
  G->>G: job 실행 전 설치 토큰 준비
  G-->>J: GITHUB_TOKEN
  J->>R: 릴리스, PR comment
  R-->>J: 성공
  J->>O: 접근 시도
  O-->>J: 거절
  Note over G,J: job이 끝나면 만료
```

`GITHUB_TOKEN`의 정체는 GitHub App 설치 토큰입니다. Actions를 켜면 GitHub이 레포에 App을 설치하고, job마다 그 App의 토큰을 받아 넣어 줍니다. 수명은 job이 끝날 때까지이고 GitHub 호스팅 러너에서는 최대 6시간입니다. 자주 언급되는 24시간은 self-hosted 러너에서 토큰을 갱신할 수 있는 한도입니다.

권한은 workflow의 `permissions`에 필요한 것만 적습니다. 적지 않으면 레포나 조직의 기본 설정을 따릅니다.

## Actions OIDC: AWS에 배포할 때

`GITHUB_TOKEN`은 GitHub 안에서만 통합니다. AWS로 갈 때는 ID token을 STS에서 바꿉니다.

![Actions에서 AWS까지 화면: job, GitHub OIDC, STS, AWS API 사이의 일곱 단계](../imgs/actions-oidc.png)

GitHub이 서명한 신원 증명서를 AWS 임시 자격증명으로 바꾸는 흐름입니다.

```mermaid
sequenceDiagram
  participant J as Actions job
  participant G as GitHub OIDC
  participant S as AWS STS
  participant A as AWS API
  J->>G: ID token 요청 (id-token write 권한)
  G-->>J: 서명된 ID token
  J->>S: AssumeRoleWithWebIdentity
  S->>G: 공개 키로 서명 확인
  S->>S: aud, sub를 Role 신뢰 정책과 비교
  S-->>J: 임시 자격증명, 기본 1시간
  J->>A: SigV4로 서명한 요청
```

2026년 7월 15일 이후 만든 레포는 `sub`의 모양이 다릅니다. 이름 뒤에 바뀌지 않는 ID가 붙습니다.

```text
기존: repo:akbun/shop:ref:refs/heads/main
신규: repo:akbun@123456/shop@456789:ref:refs/heads/main
```

레포 이름은 지우고 다시 만들 수 있지만 ID는 그럴 수 없으므로, 같은 이름을 차지한 남이 옛 신뢰 정책을 통과하는 일을 막습니다. 그날 이후 이름을 바꾸거나 옮긴 레포에도 적용되고, 기존 레포는 직접 켜야 바뀝니다. 이 저장소의 [기존 OIDC Terraform 예제](../../../computer_science/oidc/usecase/aws_and_github_action/terraform/iam.tf)는 기존 형식이라, 새 레포에 쓰면 `sub` 조건을 새 형식으로 고쳐야 합니다.

## GitHub App: 다른 레포, 다른 조직으로 갈 때

App 개인 키로 짧은 JWT를 만들고 1시간짜리 설치 토큰으로 바꾸는 흐름입니다.

```mermaid
sequenceDiagram
  participant C as Actions 또는 서버
  participant G as GitHub
  participant R as 허용한 레포
  C->>C: App 개인 키로 JWT 서명, 최대 10분
  C->>G: JWT + 필요한 레포와 권한
  G->>G: 서명, 설치 범위 확인
  G-->>C: 설치 토큰, 1시간
  C->>R: clone, PR 생성
```

PAT는 사람 계정에 묶여서 그 사람이 퇴사하면 자동화가 멈춥니다. GitHub App은 사람과 분리되고, 조직이 설치하면서 레포를 고르며, 요청할 때 레포와 권한을 더 좁힐 수 있습니다. 토큰은 설치 단위로 나오므로 조직이 둘이면 App도 두 곳에 설치하고 토큰도 각각 받습니다. 기본값인 private App은 소유한 계정에만 설치되니, 다른 조직에도 설치하려면 [공개 범위](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/making-a-github-app-public-or-private)를 바꿔야 합니다.

App 개인 키는 만료가 없습니다. 이 방식에서 가장 먼저 지킬 대상입니다.

### Actions에서는 개인 키도 없앨 수 있습니다

[GitHub App workload federation](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/workload-federation-in-github-apps)은 App JWT 대신 Actions의 ID token으로 신원을 증명합니다. 앞 절의 AWS OIDC와 같은 그림에서 토큰 발급자가 STS가 아닌 GitHub으로 바뀐 것입니다. 2026년 12월 기준 public preview이고 조건이 있습니다.

- 조직이 소유한 private App만 됩니다. 그래서 다른 조직에 설치하는 용도와는 함께 쓸 수 없습니다.
- 신뢰 정책 하나가 workflow 파일 하나와 브랜치 하나를 믿습니다.
- Actions 밖의 서버는 여전히 개인 키가 필요합니다.

[github-app-oidc.yml](../examples/github-app-oidc.yml)이 개인 키 없는 예시입니다.

## CodeBuild: 토큰을 직접 다루지 않기

CodeBuild가 비공개 레포를 clone할 때 연결 뒤의 GitHub App 토큰을 받아 쓰는 흐름입니다.

```mermaid
sequenceDiagram
  participant B as CodeBuild 빌드
  participant H as git credential helper
  participant C as CodeConnections
  participant G as GitHub 레포
  B->>B: service role의 임시 자격증명으로 시작
  B->>H: git clone, 자격증명 요청
  H->>C: Role 권한으로 토큰 요청
  C-->>H: GitHub App 설치 토큰
  H-->>B: 토큰 전달
  B->>G: clone
```

helper의 소스는 공개되어 있지 않습니다. 이 그림은 [CodeBuild 안에서 helper를 관찰한 실습](../../../computer_science/git/git_credential_helper/codebuild-lab/)과 IAM 권한 이름을 근거로 그렸습니다. 연결을 만드는 방법과 PAT에서 옮기는 순서는 [CodeBuild GitHub App 연결 실습](../../../aws/codebuild/github_connection/)에 있습니다.

## 무엇을 고를까

| 지금 쓰는 것 | 하려는 일 | 바꿀 것 |
| --- | --- | --- |
| `~/.aws/credentials`의 액세스 키 | 내 PC에서 AWS 사용 | `aws login`, 조직이면 `aws sso login` |
| 레포 secret의 AWS 키 | Actions에서 배포 | OIDC + IAM Role |
| 레포 secret의 PAT | 같은 레포에 push, 릴리스 | `GITHUB_TOKEN`. 이 토큰으로 push하면 `push` workflow가 새로 돌지 않으므로, 후속 CI가 필요하면 GitHub App |
| 레포 secret의 PAT | 다른 레포나 조직 접근 | GitHub App |
| CodeBuild에 등록한 PAT | 비공개 레포 clone | CodeConnections 연결 |
| EC2, EKS 안의 액세스 키 | 앱에서 AWS 호출 | instance profile, Pod Identity |

## 참고 문서

1. [Simplified developer access to AWS with aws login](https://aws.amazon.com/blogs/security/simplified-developer-access-to-aws-with-aws-login)
2. [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)
3. [Immutable subject claims for GitHub Actions OIDC tokens](https://blog.github.com/changelog/2026-04-23-immutable-subject-claims-for-github-actions-oidc-tokens/)
4. [Generating an installation access token for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)
