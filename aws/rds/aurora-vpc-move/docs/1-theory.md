# 1. Aurora의 VPC 이동이 애플리케이션에 미치는 영향

AWS가 2026년 11월 19일 발표한 기능은 **Aurora PostgreSQL과 Aurora MySQL 클러스터를 데이터 복사 없이 다른 VPC로 이동**하는 기능입니다. 같은 리전에서 클러스터의 DB subnet group을 바꿉니다. AWS는 클러스터 endpoint와 reader endpoint를 유지하고 DB 인스턴스의 IP를 바꿉니다. 데이터가 그대로 있고 DNS 이름도 같아도 기존 TCP 연결과 새 요청이 일시적으로 끊길 수 있습니다. [11월 19일 AWS 출시 발표][launch] · [Aurora VPC 이동 제약][move]

## 이 시나리오의 목표

| 기능 | 도구 | 입력 | 작업 | 달성할 것 |
| --- | --- | --- | --- | --- |
| VPC 이동 | Terraform, RDS CLI | 두 VPC의 DB subnet group | [실습 2](2-app-outage.md) | 클러스터 ID와 hostname을 유지하며 목적지로 이동 |
| 요청 가용성 측정 | EC2 Python 애플리케이션, CloudWatch Logs | 같은 DB endpoint에 보낸 두 종류의 요청 | [실습 2](2-app-outage.md) | 기존 연결과 새 연결의 실패·복구 시점 확인 |
| 관리 API와 사용자 경험 대조 | RDS 이벤트, 상태 폴링 | 같은 실험의 UTC 시각 | [실습 2](2-app-outage.md) | 제어 플레인 처리 시간과 관측된 요청 공백 구분 |

### 용어

| 이름 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| DB subnet group | RDS가 네트워크 인터페이스를 배치할 subnet의 집합 | 출발 VPC와 목적지 VPC에 각각 하나 |
| Writer endpoint | 현재 쓰기 인스턴스에 연결하는 Aurora DNS 이름 | 실습 내내 같은 이름 사용 |
| 기존 연결 | 애플리케이션이 이미 열어 둔 PostgreSQL 세션 | `reuse` 경로 |
| 신규 연결 | 애플리케이션이 DNS를 다시 조회하고 여는 세션 | `fresh` 경로 |
| 제어 플레인 | RDS API가 보고하는 리소스의 설정·상태 | `modifying`, `available`, RDS 이벤트 |

## Aurora와 일반 RDS

| 구분 | 이번 출시의 Aurora | 일반 RDS DB 인스턴스 |
| --- | --- | --- |
| 변경 대상 | PostgreSQL·MySQL Aurora 클러스터 | RDS DB 인스턴스 |
| API | `ModifyDBCluster` | `ModifyDBInstance` |
| 지정하는 값 | 새 DB subnet group과 대상 VPC SG | 새 DB subnet group과 대상 VPC SG |
| 접속 중단 | AWS가 VPC 이동 중 접속 중단을 명시 | AWS가 DB subnet group 변경 중 중단을 명시 |
| 주요 제약 | 기존 인스턴스 AZ마다 대상 subnet 필요, Global Database·RDS Proxy 대상·Blue/Green 등 사전 정리 | Single-AZ 인스턴스 대상, read replica 제약, 현재 DB AZ의 대상 subnet 필요 |

11월 19일 발표를 검증하기 위해 이번 실습은 Aurora를 사용합니다. 일반 RDS에 적용하는 경우 별도의 API와 제약을 먼저 확인합니다. [Aurora VPC 이동][move] · [일반 RDS의 VPC 변경][rds] · [ModifyDBInstance API][rds-api]

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| 기본 VPC와 실습 전용 app subnet | 동일한 애플리케이션 위치와 제어된 라우트 유지 |
| 대상 VPC | writer가 이동할 사설 subnet 제공 |
| VPC peering | 기본 VPC에 남은 앱에서 이동 후 writer로 이어지는 사설 경로 |
| 애플리케이션 | TLS로 같은 hostname에 접속해 이동 전 저장한 행을 읽고 요청 결과 기록 |
| RDS API와 CloudWatch Logs | 관리 상태와 애플리케이션 요청의 타임라인 제공 |

## 흐름

이동 전에는 로컬 VPC 경로를 사용하고, 이동 후에는 같은 애플리케이션이 peering으로 목적지에 연결합니다.

```mermaid
flowchart LR
    app["EC2 애플리케이션"]
    before["출발 VPC의 Aurora"]
    after["대상 VPC의 Aurora"]
    rds["RDS API"]
    logs["CloudWatch Logs"]
    app -->|"이동 전 · 같은 DNS 이름"| before
    app -->|"이동 후 · VPC peering"| after
    rds -.->|"DB subnet group 변경"| after
    app -->|"쿼리 결과 · 연결 실패"| logs
```

## 운영에서 판단할 항목

Endpoint가 유지되면 애플리케이션의 연결 문자열 변경을 줄일 수 있습니다. DNS가 기존 IP에서 대상 VPC IP로 바뀌는 동안, 열린 소켓이나 DNS를 오래 캐시한 프로세스는 계속 실패할 수 있습니다. 이동 후에는 목적지 라우팅과 SG가 맞아야 새 연결이 성공합니다. 연결 풀은 깨진 세션을 폐기하고 DNS를 다시 확인할 수 있어야 합니다. 실습은 고정 주기의 읽기 요청으로 관찰하므로 운영의 동시 요청, 트랜잭션, 커넥션 풀 설정에 따른 실제 장애 시간은 따로 평가합니다.

허용 중단 시간이 짧으면 이동 API의 처리 시간보다 애플리케이션의 복구 동작을 기준으로 계획합니다. 예정된 재시도, DB 부하, 중복 쓰기를 막는 방법, 별도 클러스터와 데이터 복제로 전환하는 대안까지 비용과 운영 복잡도를 함께 고려합니다.

## 참고 문서

1. [11월 19일 AWS 출시 발표][launch]
2. [Aurora VPC 이동과 지원 제약][move]
3. [일반 RDS의 VPC 변경][rds] · [ModifyDBInstance API][rds-api]

[launch]: https://aws.amazon.com/about-aws/whats-new/2026/11/aurora-move-clusters-to-different-vpc/
[move]: https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html
[rds]: https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.VPC2VPC.html
[rds-api]: https://docs.aws.amazon.com/AmazonRDS/latest/APIReference/API_ModifyDBInstance.html
