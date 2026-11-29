# 시나리오 7. CloudFront와 S3의 로컬 HTTP 호출

CloudFront 배포가 생성됐다는 응답과 정적 파일을 실제로 가져오는 것은 별개의 검사입니다. 이 실습은 Terraform으로 CloudFront 배포와 S3 객체를 만들고, 호스트에서 HTTP 응답 본문을 확인합니다. S3 버킷은 비공개이고 CloudFront는 OAC로 객체를 읽습니다. [AWS의 S3 오리진 접근 제한](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)

![호스트에서 CloudFront와 비공개 S3로 이어지는 로컬 요청 경로](../imgs/cloudfront-s3.png)

## CloudFront와 S3 생성

[Terraform 실습 환경](6-setup.md#docker-실행)에서 emulator를 시작한 셸을 사용합니다. 웹 실습은 DynamoDB·Lambda와 별도 state를 갖습니다. AWS provider 6.74.0은 S3 Control 태그 조회 중 로컬 주소 앞에 계정 ID를 붙여 DNS 조회에 실패했습니다. 이 실습에는 실제 요청을 검증한 5.x(검증 버전 5.100.0)을 사용합니다.

```bash
terraform -chdir=terraform/local/web init
terraform -chdir=terraform/local/web apply
```

## 호스트에서 HTTP로 HTML 읽기

Terraform에서 출력한 URL은 AWS Emulator의 CloudFront 요청 경로입니다. API 포트 하나로 요청할 수 있어 Docker에서 별도 포트를 공개할 필요가 없습니다.

```bash
viewer_url=$(terraform -chdir=terraform/local/web output -raw viewer_url)
curl -fsS --retry 12 --retry-delay 1 --cacert "$AWS_CA_BUNDLE" "$viewer_url"
```

S3 객체를 직접 확인하려면 짧게 유효한 presigned URL을 사용할 수 있습니다. `index.html`과 같은 방식으로 이미지 객체도 업로드하고 다운로드할 수 있습니다. [AWS CLI s3 presign](https://docs.aws.amazon.com/cli/latest/reference/s3/presign.html)

```bash
bucket_name=$(terraform -chdir=terraform/local/web output -raw bucket_name)
s3_url=$(aws s3 presign "s3://$bucket_name/index.html" --expires-in 60)
curl -fsS --cacert "$AWS_CA_BUNDLE" "$s3_url"
```

AWS Emulator v1.0.823에서 CloudFront 경로와 S3 presigned URL이 모두 `<h1>Hello from AWS Emulator S3</h1>`를 반환했습니다. 검증이 끝나면 웹 리소스를 삭제합니다. 이어지는 EC2 확인에는 같은 컨테이너를 사용합니다.

```bash
terraform -chdir=terraform/local/web destroy
```

## EC2의 실행 방식

AWS Emulator v1.0.823의 EC2 인스턴스는 emulator 프로세스 안에서 관리하는 가상 게스트 상태입니다. Docker 컨테이너 하나가 emulator를 실행하고, 각 `t4g.small`의 파일·서비스·부팅 결과는 emulator가 관리합니다. 인스턴스별 Docker 컨테이너나 VM, Nginx 프로세스는 생성되지 않습니다. AWS provider 6.74.0에서 `aws_instance`를 생성하고 `running` 조회와 삭제를 확인했습니다. [v1.0.823의 EC2 user data 구현](https://github.com/aws/aws-emulator/blob/v1.0.823/services/service-com-amazonaws-ec2-amazonec2/src/state/guest_user_data.rs) · [SSM guest 실행 구현](https://github.com/aws/aws-emulator/blob/v1.0.823/services/service-com-amazonaws-ssm-amazonssm/src/state/guest_execution.rs)

![Docker 컨테이너의 AWS Emulator 프로세스가 관리하는 EC2 게스트 상태](../imgs/ec2-guest-model.png)

## Nginx와 SSM 실측

별도의 로컬 Amazon Linux 2023 `t4g.small`에 `AmazonSSMManagedInstanceCore`를 연결한 인스턴스 프로파일을 붙였습니다. 재현할 때는 로컬 계정 ID `000000000000`을 확인하고 아래 내용을 `nginx-user-data.sh`로 저장합니다. `/dev/console`의 고유 문구로 해당 user data가 처리됐는지 확인합니다. [EC2 user data 문서](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/user-data.html)

```bash
#!/bin/bash
set -e
dnf install -y nginx
systemctl enable --now nginx
curl -fsS http://127.0.0.1/
echo EMULATOR_NGINX_STARTED >/dev/console
```

아래 명령은 EC2 실행 역할과 인스턴스를 생성하고 `running`을 기다립니다.

```bash
aws iam create-role --role-name guest-lab --assume-role-policy-document \
  '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
aws iam attach-role-policy --role-name guest-lab \
  --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
aws iam create-instance-profile --instance-profile-name guest-lab
aws iam add-role-to-instance-profile --instance-profile-name guest-lab --role-name guest-lab
ami_id=$(aws ec2 describe-images --owners amazon --filters 'Name=name,Values=al2023-ami-*-arm64' \
  --query 'Images[0].ImageId' --output text)
instance_id=$(aws ec2 run-instances --image-id "$ami_id" --instance-type t4g.small \
  --iam-instance-profile Name=guest-lab --user-data file://nginx-user-data.sh \
  --query 'Instances[0].InstanceId' --output text)
aws ec2 wait instance-running --instance-ids "$instance_id"
```

아래 명령으로 콘솔 로그, Run Command와 대화형 세션을 확인합니다. `GetCommandInvocation`이 `Pending`이면 최종 상태가 나올 때까지 다시 조회합니다. [AWS Run Command](https://docs.aws.amazon.com/systems-manager/latest/userguide/run-command.html) · [Session Manager 세션 시작](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html)

```bash
aws ec2 get-console-output --instance-id "$instance_id" --query Output --output text
command_id=$(aws ssm send-command --instance-ids "$instance_id" \
  --document-name AWS-RunShellScript --parameters 'commands=["curl -fsS http://127.0.0.1/"]' \
  --query Command.CommandId --output text)
aws ssm get-command-invocation --command-id "$command_id" --instance-id "$instance_id" \
  --query '{Status:Status,Output:StandardOutputContent}'
aws ssm start-session --target "$instance_id"
```

| 검사 | v1.0.823에서 관측한 결과 |
|---|---|
| user data | `GetConsoleOutput`에 `EMULATOR_NGINX_STARTED`와 `Welcome to nginx!` 표시 |
| 호스트에서 직접 HTTP | 보안 그룹에 TCP 80을 허용한 뒤 반환 주소 `127.0.0.2:80`에 접속했으나 macOS에서는 타임아웃, emulator 컨테이너에서는 연결 거부 |
| SSM Run Command | `echo emulator-ssm-probe`와 게스트 내부 `curl http://127.0.0.1/`는 `Success`. curl의 stdout에 Nginx HTML 반환. `uname -s`는 `Failed` |
| SSM Session Manager | 플러그인 1.2.707.0에서 세션 시작과 ID 표시까지 확인. 입력한 명령의 실행 결과와 대화형 프롬프트는 관측되지 않음 |

호스트 접속을 재현하려면 로컬 기본 보안 그룹에 TCP 80을 허용한 뒤 반환된 loopback IP를 요청합니다. 세션이 응답을 멈추면 `Ctrl+C`로 빠져나오고, 표시된 세션 ID를 `aws ssm terminate-session --session-id`에 전달합니다.

```bash
group_id=$(aws ec2 describe-instances --instance-ids "$instance_id" \
  --query 'Reservations[0].Instances[0].SecurityGroups[0].GroupId' --output text)
aws ec2 authorize-security-group-ingress --group-id "$group_id" \
  --protocol tcp --port 80 --cidr 127.0.0.0/8
public_ip=$(aws ec2 describe-instances --instance-ids "$instance_id" \
  --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
case "$public_ip" in
  127.*) curl --noproxy '*' --max-time 4 "http://$public_ip/" ;;
esac
```

실습을 마치면 인스턴스를 종료하고 컨테이너를 내립니다. 이 컨테이너가 유지하던 로컬 IAM과 보안 그룹 상태도 사라집니다.

```bash
aws ec2 terminate-instances --instance-ids "$instance_id"
make down
```
