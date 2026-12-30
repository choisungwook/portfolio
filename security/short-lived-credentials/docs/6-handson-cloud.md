# 6. AWS와 GitHub에서 같은 로그 찾기

[로컬 실습](5-handson-log.md)에서 본 사건을 실제 서비스의 로그에서 찾습니다. 이 문서의 명령과 workflow는 공식 문서를 근거로 썼고 실제 계정에서 실행하지 않았습니다. 처음 따라 할 때는 실습용 계정과 레포를 씁니다.

## 로컬 로그와 실제 로그의 대응

| 로컬 로그 | AWS, GitHub에서 찾을 것 |
| --- | --- |
| `ISSUE_CODE`, `ISSUE_TOKENS` | CloudTrail의 `AuthorizeOAuth2Access`, `CreateOAuth2Token` |
| `ISSUE_ID_TOKEN` | workflow에서 출력한 claim |
| `ISSUE_TEMP_CREDENTIAL` | CloudTrail의 `AssumeRoleWithWebIdentity` |
| `ALLOW` | CloudTrail의 각 API 기록에 남은 `userIdentity` |
| `DENY` | CloudTrail 기록의 `errorCode` |

## aws login

### 1. 로그인 전후의 자격증명 출처 비교

영구 키가 남아 있으면 어떤 자격증명을 쓰는지 헷갈리므로 새 프로파일을 씁니다.

```bash
aws --version
aws login --profile short-lived
aws configure list --profile short-lived
aws sts get-caller-identity --profile short-lived
```

`aws configure list`의 `TYPE` 열에서 자격증명이 `~/.aws/credentials`가 아닌 로그인에서 왔는지 확인합니다.

### 2. CloudTrail에서 로그인 기록 확인

로그인한 리전에 기록됩니다. 기록이 보이기까지 몇 분 걸릴 수 있습니다.

```bash
aws cloudtrail lookup-events --profile short-lived \
  --lookup-attributes AttributeKey=EventName,AttributeValue=CreateOAuth2Token \
  --max-results 5 \
  --query 'Events[].{time:EventTime,name:EventName,user:Username}' --output table
```

15분 넘게 명령을 계속 실행하면 갱신 기록이 하나 더 생깁니다. 로컬 실습 `oauth`의 `ISSUE_TOKENS`가 두 번 나온 것과 같은 사건입니다.

### 3. 로그아웃

실습이 끝나면 캐시에 남은 로그인을 지웁니다.

```bash
aws logout --profile short-lived
```

## GitHub Actions OIDC

### 1. sub 확인

[oidc-claims.yml](../examples/oidc-claims.yml)을 실습용 레포의 `.github/workflows/`에 넣고 실행합니다. 로그에 나온 `sub`를 그대로 신뢰 정책에 씁니다. 2026년 7월 15일 이후 만든 레포라면 이름 뒤에 `@숫자`가 붙습니다.

### 2. IAM Role 생성

[기존 Terraform 예제](../../../computer_science/oidc/usecase/aws_and_github_action/terraform/)를 쓰고 `sub` 조건을 앞 단계에서 본 값으로 고칩니다. IAM OIDC provider는 계정에 URL마다 하나이므로 이미 있으면 새로 만들지 않습니다.

### 3. 임시 신원 확인

[aws-oidc.yml](../examples/aws-oidc.yml)을 실행하면 ARN이 `assumed-role/<Role 이름>/gha-<실행 번호>` 모양으로 나옵니다. 세션 이름에 실행 번호를 넣었으므로 CloudTrail 기록에서 어느 workflow 실행인지 바로 찾습니다. 앞에서 로그아웃했다면 다시 로그인하고, workflow가 쓴 리전을 조회합니다.

```bash
aws login --profile short-lived --region ap-northeast-2
aws cloudtrail lookup-events --profile short-lived --region ap-northeast-2 \
  --lookup-attributes AttributeKey=EventName,AttributeValue=AssumeRoleWithWebIdentity \
  --max-results 5 \
  --query 'Events[].CloudTrailEvent' --output text
```

### 4. 거절 확인

`main`이 아닌 브랜치에서 실행하도록 workflow를 바꾸면 `sub`가 달라져 거절됩니다. 로컬 실습 `trust`와 같은 결과입니다. 이 단계를 건너뛰면 신뢰 정책이 너무 넓은지 알 수 없습니다.

## GitHub App

1. **Settings** → **Developer settings** → **GitHub Apps** → **New GitHub App**에서 App을 만들고 `Contents: Read-only`만 줍니다.
2. App을 설치하면서 **Only select repositories**로 레포 하나를 고릅니다.
3. Client ID는 variable `APP_CLIENT_ID`, 개인 키는 secret `APP_PRIVATE_KEY`에 넣습니다.
4. [github-app.yml](../examples/github-app.yml)의 `shop-chart`를 고른 레포 이름으로 바꾸고 실행합니다.
5. `repositories`를 고르지 않은 레포로 바꿔 다시 실행하고, 토큰 발급이 실패하는지 확인합니다.
6. 조직 소유 private App이면 신뢰 정책을 만들고 [github-app-oidc.yml](../examples/github-app-oidc.yml)로 바꿉니다. 성공하면 `APP_PRIVATE_KEY` secret을 지웁니다.

action은 job이 끝날 때 토큰을 폐기합니다. 토큰을 다른 job으로 넘기지 않고 필요한 job에서 새로 받습니다.

## 참고 문서

1. [Simplified developer access to AWS with aws login](https://aws.amazon.com/blogs/security/simplified-developer-access-to-aws-with-aws-login)
2. [actions/create-github-app-token](https://github.com/actions/create-github-app-token)
3. [aws-actions/configure-aws-credentials](https://github.com/aws-actions/configure-aws-credentials)
