# 1. 단기 토큰의 공통 원리

단기 토큰은 "비밀을 저장해 두고 꺼내 쓰는 방식"을 "그때그때 신원을 증명하고 받아 쓰는 방식"으로 바꿉니다. `aws login`, GitHub Actions, GitHub App은 이름과 화면이 다르지만 아래 다섯 단계를 벗어나지 않습니다.

## 영구 키는 소유만 확인합니다

AWS 액세스 키로 들어온 요청을 받으면 AWS는 키가 맞는지 확인합니다. 키를 든 사람이 원래 주인인지는 알 수 없습니다. 키가 로그나 커밋으로 새면 도둑도 같은 응답을 받고, 누군가 알아채고 폐기할 때까지 그 상태가 이어집니다.

공격이 빨라질수록 "알아채고 폐기하기"는 늦습니다. Wiz는 2026년 12월 글에서 AI를 쓴 공격이 [침입에서 피해까지 몇 분 만에 진행된다](https://www.wiz.io/blog/defending-against-ai-powered-attacks)고 적었습니다. 사람의 대응 속도에 기대지 않으려면 자격증명이 스스로 만료되어야 합니다.

## 다섯 단계

요청자가 신원을 증명하고 만료가 있는 토큰을 받아 쓰는 흐름입니다.

```mermaid
sequenceDiagram
  participant C as 요청자
  participant I as 신원 발급자 (IdP)
  participant T as 토큰 발급자
  participant R as 리소스
  C->>I: 1. 신원 증명
  I-->>C: 서명된 신원 증명서
  C->>T: 2. 증명서 제출
  T->>T: 서명, 대상, 신뢰 정책 검증
  T-->>C: 3. 단기 토큰 발급
  C->>R: 4. 토큰으로 요청
  R-->>C: 응답
  Note over C,R: 5. 만료. 이후 요청은 거절되고 1단계부터 다시 시작
```

| 단계 | 답해야 하는 질문 | 여기가 약하면 |
| --- | --- | --- |
| 신원 증명 | 무엇으로 나를 증명하는가 | 증명 수단을 훔친 사람이 계속 토큰을 받습니다 |
| 검증 | 누구의 증명서를, 어떤 조건으로 믿는가 | 남의 레포나 남의 서비스가 내 토큰을 받습니다 |
| 단기 발급 | 권한과 수명을 얼마나 줄이는가 | 토큰 하나가 새도 피해가 커집니다 |
| 사용 | 요청마다 무엇을 확인하는가 | 만료되거나 범위를 벗어난 요청이 통과합니다 |
| 만료 | 언제, 어떻게 끊기는가 | 단기 토큰이 영구 키와 다를 바 없어집니다 |

처음 보는 토큰 발급 방식을 만나면 이 다섯 질문에 답을 채워 보면 됩니다. 채워지지 않는 칸이 그 방식에서 조심할 자리입니다.

![공통 틀 화면: 요청자, 신원 발급자, 토큰 발급자, 리소스 사이의 일곱 단계](../imgs/common-flow.png)

## 서비스마다 바뀌는 것은 칸의 값입니다

| 방식 | 신원 증명 | 토큰 발급자 | 받는 것 | 수명 | 사람이 보관할 영구 비밀 |
| --- | --- | --- | --- | --- | --- |
| `aws login` | 콘솔 로그인, MFA | AWS Sign-In | 임시 자격증명 | 약 15분마다 갱신, 세션 기본 최대 12시간 | 콘솔 로그인 수단 |
| `GITHUB_TOKEN` | GitHub이 직접 실행한 job | GitHub | 설치 토큰 | job 종료까지. GitHub 호스팅 러너 최대 6시간, self-hosted 최대 24시간 | 없음 |
| Actions OIDC → AWS | GitHub이 서명한 ID token | AWS STS | 임시 자격증명 | 기본 1시간, 최소 15분 | 없음 |
| GitHub App | App 개인 키로 서명한 JWT | GitHub | 설치 토큰 | 1시간 | App 개인 키. Actions에서는 OIDC로 없앨 수 있음(public preview) |
| CodeBuild 연결 | CodeBuild service role | CodeConnections와 GitHub | 설치 토큰 | 설치 토큰이라 1시간으로 추정, `확인 필요` | 없음 |

마지막 열을 보면 영구 비밀이 모두 사라지지는 않습니다. GitHub App은 여러 곳에 흩어진 PAT를 개인 키 하나로 모으는 방식입니다. 그 키 하나를 제대로 지키는 일이 남습니다. Actions에서 쓰는 조직 소유 App이라면 [workload federation](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/workload-federation-in-github-apps)으로 개인 키까지 없앨 수 있는데, 2026년 12월 기준 public preview입니다.

## 단기 토큰이 막는 것과 못 막는 것

![유출 비교 화면: 영구 액세스 키는 끝이 없고 나머지는 6시간에서 15분 사이에 끝나는 막대그래프](../imgs/leak-window.png)

단기 토큰도 훔칠 수 있습니다. 2026년 10월 한 침해 사고는 [Terraform runner의 훔친 세션](https://cybersecuritynews.com/ai-powered-hackers/)에서 시작됐습니다. 단기 토큰이 줄이는 것은 훔친 뒤에 쓸 수 있는 시간과 범위입니다. 토큰을 새로 받을 수 있는 자리, 예를 들어 CI runner나 로그인 캐시를 빼앗기면 공격자도 새 토큰을 받습니다.

| 상황 | 단기 토큰의 효과 |
| --- | --- |
| 옛 로그, 커밋, 백업에서 토큰 발견 | 이미 만료되어 쓸 수 없습니다 |
| 방금 발급된 토큰 탈취 | 만료 전까지 토큰의 권한 안에서 쓰입니다 |
| runner나 개발자 PC 장악 | 막지 못합니다. 격리, 최소 권한, 탐지가 필요합니다 |
| 신뢰 정책이 느슨함 | 막지 못합니다. 공격자가 정상 절차로 토큰을 받습니다 |

## 참고 문서

1. [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token)
2. [Login for AWS local development using console credentials](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html)
3. [Compare AWS STS credentials](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_sts-comparison.html)
4. [Generating an installation access token for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)
