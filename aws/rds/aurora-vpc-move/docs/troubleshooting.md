# Aurora VPC 이동 실습 문제 해결

| 증상 | 확인할 곳 | 대응 |
| --- | --- | --- |
| CLI가 `--db-subnet-group-name`을 받지 않음 | `aws --version`과 ModifyDBCluster의 input skeleton | 해당 인자를 지원하는 AWS CLI v2로 갱신합니다. |
| SSM에서 앱은 실행 중인데 로그가 바로 보이지 않음 | 명령 상태, log stream의 `/stdout`·`/stderr`, 인스턴스 역할 | 기본 업로드가 약 30초 주기이므로 앱이 기록한 UTC 시각을 기준으로 분석합니다. |
| 오랫동안 연결이 복구되지 않음 | 앱의 `dns_vpc`, DB의 대상 subnet group, 양쪽 peering 라우트, target SG | 새 주소로의 왕복 경로를 확인합니다. endpoint가 새 IP를 반환하는지 확인하고 기존 연결을 폐기합니다. |
| RDS가 이동을 거부함 | 대상 subnet의 AZ, pending 변경, RDS 이벤트 | 모든 DB 인스턴스의 AZ가 목적지 subnet group에 있는지 확인합니다. 이동과 충돌하는 기능은 AWS 문서에 따라 분리합니다. |
| Terraform plan이 실습 시작과 다른 리소스를 보여 줌 | 현재 계정·리전, 상태 파일, 대상 subnet group | 동일한 실습 상태로 정리합니다. 현재 DB 상태를 먼저 읽고 의도한 이동이 기록돼 있는지 확인합니다. |

## 참고 문서

1. [Aurora VPC 이동과 실패 처리](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)
2. [SSM Run Command의 CloudWatch Logs 출력](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-rc-setting-up-cwlogs.html)
