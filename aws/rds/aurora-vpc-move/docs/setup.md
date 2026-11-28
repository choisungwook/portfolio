# Aurora VPC 이동 실습 환경

## 비용과 리전 선택

공개 AWS 가격표의 Aurora PostgreSQL Standard Serverless v2 온디맨드 ACU 단가를 비교했습니다. 버지니아, 오하이오, 오리건의 $0.12/ACU-시간이 조회한 공개 단가 중 공동 최저였습니다. 기존 기본 VPC가 있는 버지니아(`us-east-1`)를 사용했습니다. 버지니아의 Aurora PostgreSQL Standard `db.t4g.medium` 온디맨드 단가는 $0.073/시간이었습니다.

| 구성 | 비용 기준 |
| --- | --- |
| Aurora PostgreSQL Serverless v2 writer 한 대 | 0.5~1 ACU. 0.5 ACU 고정 구간의 compute 환산액은 $0.06/시간 |
| Aurora Standard 스토리지와 I/O | 사용량에 따른 별도 과금 |
| Graviton EC2, gp3, 공개 IPv4, CloudWatch Logs, Secrets Manager | 실습에 필요한 시간과 사용량에 따른 별도 과금 |

최소 0.5 ACU를 사용해 자동 일시 중지에서 복귀하는 지연을 측정에서 제외합니다. 0.5 ACU는 용량의 하한이므로 실행 중 사용량에 따라 compute 비용이 올라갈 수 있습니다. 실습의 `ServerlessDatabaseCapacity` 1분 표본에서 writer가 1 ACU를 사용했습니다. $0.06/시간은 하한 기준 환산액이며 실험 중 사용량이나 최종 청구액으로 해석할 수 없습니다. [Aurora 요금표](https://aws.amazon.com/rds/aurora/pricing/) · [Aurora 자동 중지 조건](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html)

## 준비

Terraform 1.11 이상, `DBSubnetGroupName`을 지원하는 AWS CLI v2와 `jq`를 사용합니다. 현재 AWS 자격 증명은 EC2·VPC·RDS·IAM·CloudWatch Logs·Secrets Manager 및 Systems Manager Run Command에 접근할 수 있어야 합니다. 소스는 기본 VPC이고, 애플리케이션의 새 subnet에는 별도 라우팅 테이블을 연결합니다. 기존 subnet의 라우팅은 그대로 사용합니다. 목적지에는 두 AZ의 사설 subnet과 VPC peering을 만듭니다.

### 1. Terraform 구성 확인과 생성

저장소 루트에서 실습 디렉터리로 이동합니다. Terraform 상태와 AWS CLI는 같은 계정·리전을 사용해야 합니다.

```bash
cd aws/rds/aurora-vpc-move
export AWS_REGION=us-east-1 AWS_PAGER=""
aws rds modify-db-cluster --generate-cli-skeleton input | jq 'has("DBSubnetGroupName")'
terraform -chdir=terraform init
terraform -chdir=terraform plan
terraform -chdir=terraform apply
```

[네트워크 구성](../terraform/network.tf)은 기본 VPC 안에 실습 전용 app subnet을 추가합니다. 기본 VPC에서 해당 CIDR이 사용 중이면 청구 리소스를 생성하기 전에 plan의 subnet 값을 확인하고 비어 있는 범위를 `probe_subnet_index`로 선택합니다. 대상 CIDR도 출발 VPC의 주소 범위와 겹치지 않아야 합니다.

DB는 사설 주소와 앱 SG에서 오는 PostgreSQL 연결만 사용합니다. 앱 EC2에는 인바운드 규칙이 없으며 Systems Manager와 필요한 패키지 다운로드를 위해 HTTPS egress를 사용합니다. DB 비밀번호는 Secrets Manager가 관리합니다. 실습 앱은 기준 행을 만들기 위해 이 DB에만 한정된 관리자 비밀을 읽습니다. 운영 앱에는 업무에 필요한 SQL 권한만 가진 계정을 사용합니다.

### 2. 실행 값을 준비하고 앱을 시작

Terraform output JSON에 계정의 리소스 식별자가 있으므로 임시 경로에 둡니다. `start-app.sh`의 두 번째 값은 실행 상한(초)입니다.

```bash
export LAB_DIR=$(mktemp -d)
terraform -chdir=terraform output -json lab > "$LAB_DIR/config.json"
export APP_ID=$(jq -r .instance "$LAB_DIR/config.json")
aws ssm describe-instance-information --filters "Key=InstanceIds,Values=$APP_ID" \
  --query 'InstanceInformationList[0].PingStatus' --output text
```

`Online`이 나올 때까지 상태 조회를 반복합니다. 그 뒤 애플리케이션을 시작합니다.

```bash
CMD_ID=$(bash scripts/start-app.sh "$LAB_DIR/config.json" 900)
```

명령이 성공하면 `CMD_ID`에 Run Command ID가 저장됩니다. 다음은 [요청 중단 시간 관찰](2-app-outage.md)입니다.

## 정리

### 1. 로그와 RDS 이벤트를 저장하고 애플리케이션 종료

CloudWatch 로그 그룹도 삭제 대상입니다. 조회 내용과 제어 플레인 타임라인을 먼저 저장합니다. 이동이 끝나기 전에는 출발 VPC의 subnet 또는 SG를 삭제하지 않습니다.

```bash
aws ssm send-command --instance-ids "$APP_ID" --document-name AWS-RunShellScript \
  --parameters '{"commands":["touch /opt/aurora-vpc-lab/stop"]}'
aws ssm wait command-executed --command-id "$CMD_ID" --instance-id "$APP_ID"
bash scripts/get-app-logs.sh "$LAB_DIR/config.json" "$CMD_ID" > "$LAB_DIR/app.jsonl"
cluster=$(jq -r .cluster "$LAB_DIR/config.json")
aws rds describe-events --source-type db-cluster --source-identifier "$cluster" --duration 60 \
  > "$LAB_DIR/cluster-events.json"
```

아래 검사가 `true`를 반환하면 앱의 시작·종료 이벤트가 있고 각 경로의 요청 순번이 1부터 이어집니다.

```bash
jq -se '. as $records |
  any(.[]; .event == "ready") and any(.[]; .event == "stopped") and
  all(["reuse", "fresh"][]; . as $lane |
    [$records[] | select(.lane == $lane) | .seq] | sort |
    length > 0 and . == [range(1; length + 1)])' "$LAB_DIR/app.jsonl"
```

검사에 실패하면 CloudWatch 업로드를 기다렸다가 로그를 다시 가져옵니다. 짧은 실행에서 요청이 빠졌다면 SSM 명령의 직접 stdout과 합쳐 같은 검사를 반복합니다. 긴 실행에서는 직접 조회의 출력 길이가 제한되므로 CloudWatch 로그를 주기적으로 저장합니다.

```bash
aws ssm get-command-invocation --command-id "$CMD_ID" --instance-id "$APP_ID" \
  --query StandardOutputContent --output text > "$LAB_DIR/ssm-stdout.jsonl"
jq -cRs 'split("\n") | map(fromjson? | select(type == "object")) |
  unique_by([.event, .lane, .seq]) | sort_by(.at)[]' \
  "$LAB_DIR/app.jsonl" "$LAB_DIR/ssm-stdout.jsonl" > "$LAB_DIR/app-merged.jsonl"
```

검사를 통과한 로그를 사용해 `uv`로 타임라인을 그립니다. 병합한 로그를 검증했다면 첫 번째 인자에 `app-merged.jsonl`을 지정합니다.

```bash
uv run scripts/plot-observations.py "$LAB_DIR/app.jsonl" "$LAB_DIR/rds-state.jsonl" "$LAB_DIR/timeline.png"
```

### 2. 리소스 삭제와 검증

Terraform state를 유지한 채 삭제합니다. 실습 데이터에 대한 최종 스냅샷은 건너뜁니다. 클러스터가 목적지에 있다는 사실은 Terraform 새로 고침에 반영하며, 변경 실험을 위해 이전 subnet group과 SG로 자동 복귀시키지 않도록 [수명 주기 설정](../terraform/database.tf)을 사용합니다.

```bash
terraform -chdir=terraform destroy
terraform -chdir=terraform state list
aws rds describe-db-clusters --query "length(DBClusters[?DBClusterIdentifier=='$cluster'])" --output text
aws ec2 describe-instances --filters "Name=tag:Project,Values=$cluster" \
  Name=instance-state-name,Values=pending,running,stopping,stopped,shutting-down \
  --query 'length(Reservations[].Instances[])' --output text
```

Terraform state가 비어 있고 DB 및 실행 중인 실습 EC2 개수가 모두 0이어야 합니다. 대상 VPC·peering과 로그 그룹, 관리형 비밀, 저장소 및 스냅샷도 실습 식별자와 태그로 대조합니다. 기존 기본 VPC는 계속 사용합니다.

### 삭제 검증 결과

Terraform 리소스 33개를 삭제했고 state는 비었습니다. AWS API에서 Aurora writer와 클러스터, subnet group, 수동 스냅샷과 자동 백업, 관리형 비밀, EC2·EBS·ENI, 대상 VPC·peering, 실습 subnet·SG, CloudWatch 로그 그룹과 IAM 역할·인스턴스 프로파일이 모두 0건임을 확인했습니다. 기본 VPC는 그대로 조회됐습니다.
