# AWS Emulator 핸즈온: 계정 없이 로컬에서 AWS API 테스트하기

2026년 11월에 나온 AWS Emulator를 macOS Docker로 띄워, 같은 boto3 코드를 emulator와 실제 AWS에서 나란히 실행합니다. 속도와 오류 응답이 얼마나 같은지, IAM 정책과 리전 같은 한계가 어디인지, AI agent용 `aws-emulator` skill의 호환성 점검이 무엇을 근거로 판정하는지 확인합니다. 로컬 Terraform 실습에서는 DynamoDB에 저장한 값을 Lambda로 바꾸고, CloudFront를 통해 S3 객체도 읽습니다. Lambda 실습에서는 단위 테스트가 놓치는 권한·계산·패키징 오류를 emulator 호출로 잡고, SAM과 Terraform 배포 결과를 같은 검사로 확인합니다.

## 문서

| 문서 | 내용 |
|---|---|
| [1-feature-map.md](docs/1-feature-map.md) | 기능 지도, 용어, 대안 비교, 시나리오 순서 |
| [setup.md](docs/setup.md) | Docker 이미지 빌드, 실행, 연결, 정리 |
| [2-endpoint-switch.md](docs/2-endpoint-switch.md) | 코드 변경 없이 endpoint만 바꾸기, 실제 AWS와 속도 비교 |
| [3-fidelity.md](docs/3-fidelity.md) | 오류 응답 7건 대조, release별 서비스 fidelity 점수 |
| [4-limits.md](docs/4-limits.md) | IAM 정책, 버킷 정책, 리전, 재시작, 서명 검사 |
| [5-agent-skill.md](docs/5-agent-skill.md) | `aws-emulator` skill 설치와 호환성 점검 판정 |
| [6-setup.md](docs/6-setup.md) | 로컬과 실제 AWS Terraform 구성, Docker 실행 |
| [6-local-integration.md](docs/6-local-integration.md) | DynamoDB 항목 쓰기·조회·삭제, Lambda 업데이트, SNS 추가 실습 |
| [7-emulator-infrastructure.md](docs/7-emulator-infrastructure.md) | Terraform CloudFront·S3 정적 파일 서빙과 EC2 API 확인 |
| [8-lambda-code-errors.md](docs/8-lambda-code-errors.md) | 의도적 오류(실행 역할 권한, 문자열 곱셈)를 emulator 호출로 잡고 고치기 |
| [9-lambda-deploy-sam-terraform.md](docs/9-lambda-deploy-sam-terraform.md) | SAM과 Terraform으로 emulator에 배포하고 handler·패키징 실수 잡기 |
| [troubleshooting.md](docs/troubleshooting.md) | 실습 중 겪은 문제와 해결 |

## 실습 코드

| 경로 | 내용 |
|---|---|
| [docker/Dockerfile](docker/Dockerfile) | aarch64 RPM으로 만드는 emulator 이미지 |
| [docker-compose.yml](docker-compose.yml) | `make up`과 `make down`으로 로컬 emulator 실행 및 정리 |
| [emulator.env](emulator.env) | CLI와 SDK를 emulator로 보내는 환경 변수 |
| [app/order_flow.py](app/order_flow.py) | S3, DynamoDB, SQS에 주문을 기록하는 앱. endpoint와 자격 증명이 코드에 없음 |
| [probes/](probes/) | 오류 응답과 정책 비교, DynamoDB·Lambda·SNS 통합 검증, Lambda 호출 검사(`lambda_check.py`) |
| [lambda/](lambda/) | 주문 총액 Lambda 코드(`src/`), 의도적 버그 버전(`buggy/`), SAM 템플릿(`sam/`) |
| [terraform/local/order-total](terraform/local/order-total/) | 같은 Lambda를 Terraform으로 emulator에 배포하는 구성 |

## 활용: 로컬 콘솔로 emulator 리소스 보기

AWS Emulator에는 CLI와 SDK만 있고 화면이 없습니다. 같은 저장소의 [akbun-aws-emulator-console](../../product/akbun-aws-emulator-console/)은 AWS 콘솔과 비슷한 웹 화면에서 emulator의 Lambda, DynamoDB, S3, SQS, IAM 등을 조회하고 바꾸는 비공식 도구입니다. 시나리오 8에서 테이블에 남은 항목을 보거나 함수를 테스트 호출할 때 `scan`과 `invoke` 명령 대신 쓸 수 있습니다.

콘솔은 `~/.aws/emulator/<포트>/`의 CA와 키를 읽으며, 이 workspace의 `make up`이 같은 위치에 파일을 씁니다. 따라서 emulator를 이 workspace에서 띄운 뒤 콘솔의 웹 앱만 실행하면 됩니다. Node.js만 있으면 되고 `npm install`은 필요 없습니다.

```bash
cd aws/aws-emulator && make up
```

다른 터미널에서 콘솔 웹 앱을 실행하고 <http://127.0.0.1:4597>을 엽니다. 로그인 화면에서 **Root user**를 고르고 **Sign in**을 누릅니다.

```bash
cd product/akbun-aws-emulator-console/workspace && npm run web
```

`EMULATOR_STATE_DIR`이나 `EMULATOR_PORT`를 바꿨다면 콘솔에도 `EMULATOR_HOME="$EMULATOR_STATE_DIR"`를 주고, 오른쪽 위 **Settings**에서 포트를 맞춥니다.

이 workspace는 `emulator.env`로 `us-west-2`를 쓰고, emulator는 SQS, DynamoDB, Lambda 같은 리전 서비스를 리전별로 분리합니다. 콘솔은 처음에 emulator 기본 리전(`us-east-1`)으로 열리므로, 실습 리소스를 보려면 AWS 콘솔처럼 상단 바의 리전 메뉴에서 **US West (Oregon)**을 고릅니다. 고른 리전은 다시 열어도 유지되고, IAM처럼 리전이 없는 서비스는 어느 리전에서나 보입니다.
