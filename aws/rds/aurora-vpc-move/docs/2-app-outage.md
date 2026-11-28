# 2. 애플리케이션 요청으로 VPC 이동 중단 관찰

## 이 시나리오의 목표

| 기능 | 도구 | 입력 | 작업 | 달성할 것 |
| --- | --- | --- | --- | --- |
| 기준 요청 기록 | SSM Run Command, CloudWatch Logs | 출발 VPC의 동일 writer endpoint | 1. 두 요청 경로의 성공 확인 | 이동 전 기준선 확보 |
| 클러스터 이동 | AWS CLI | 대상 subnet group과 SG | 2. 이동 요청과 RDS 상태 기록 | API 작업 시간 산출 |
| 요청 복구 확인 | 앱 로그, RDS 이벤트 | 앱과 제어 플레인의 UTC 타임라인 | 3. 이동 뒤 같은 행 조회 | 연결 재사용·신규 연결의 실패와 복구를 분리 |

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| `reuse` | 한 PostgreSQL 세션을 보관하는 요청 경로 | 오류가 나면 세션을 폐기하고 다음 요청에서 재연결 |
| `fresh` | 매 요청 때 DNS를 다시 조회하고 새로 연결하는 경로 | 성공·실패 여부를 기록한 뒤 연결 닫기 |
| 연결 세대 | 해당 경로가 새 연결에 성공한 횟수 | `generation`이 증가하면 기존 TCP 세션이 교체된 것 |
| 기준 행 | 이동 전 저장한 비교 대상 데이터 | `migration_marker` 테이블의 `before-move` |

한 종류의 연결만 보면 원인을 놓치기 쉽습니다. DNS에 새 IP가 나와도 기존 연결의 목적지는 바뀌지 않습니다. 두 경로 모두 끊긴다면 기존 소켓에 더해 새 연결도 영향받았다는 관측입니다.

## 컴포넌트 역할

| 위치 | 기록하는 값 |
| --- | --- |
| EC2의 [probe.py](../app/probe.py) | UTC 종료 시각, 요청 순서, 연결 세대, SQL 결과, 소요 시간, DNS와 DB 주소의 VPC 범주 |
| CloudWatch Logs | 두 경로의 JSONL 로그 |
| [이동 스크립트](../scripts/move.sh) | API 요청·수락, cluster·writer 상태, 목적지 subnet group, endpoint와 리소스 ID 동일 여부 |
| RDS Events | 엔진이 발행한 변경 이벤트 |

## 흐름

애플리케이션은 같은 hostname을 계속 사용하고, RDS 이동은 별도 제어 요청으로 보냅니다.

```mermaid
sequenceDiagram
    participant Op as AWS CLI
    participant App as EC2 앱
    participant DB as Aurora writer
    participant Log as CloudWatch Logs
    App->>DB: 기존 세션과 신규 세션으로 기준 행 조회
    App->>Log: 성공 기록
    Op->>DB: ModifyDBCluster
    App->>DB: 같은 hostname으로 요청 지속
    App->>Log: 쿼리 또는 연결 결과 기록
    Op->>DB: 대상 subnet group과 writer 상태 확인
    App->>DB: 같은 기준 행 재조회
    App->>Log: 새 VPC에서 성공 기록
```

## 실습

[환경 구성](setup.md)에서 시작한 앱을 유지한 채 진행합니다. 아래 명령은 workspace 루트 기준입니다.

### 1. 이동 전 성공 요청 확인

CloudWatch에는 Systems Manager 명령별로 출력이 쌓입니다. stdout 로그를 파일로 가져와 같은 DB를 바라보는 두 경로의 최근 결과를 확인합니다.

```bash
bash scripts/get-app-logs.sh "$LAB_DIR/config.json" "$CMD_ID" > "$LAB_DIR/app.jsonl"
jq -c 'select(.result=="ok") | {at,lane,generation,server_vpc,marker}' "$LAB_DIR/app.jsonl" | tail -10
```

각 경로에서 `server_vpc=source`와 `marker=before-move`가 보여야 합니다. 출발 조건을 확인한 뒤 이동을 실행합니다. SSM이 CloudWatch에 출력 파일을 주기적으로 올리므로 로그의 표시 시각과 앱 내부의 `at`는 다를 수 있습니다. [SSM Run Command 로그 주기](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-rc-setting-up-cwlogs.html)

### 2. RDS 이동 시작과 상태 확인

이동 스크립트는 대상 DB subnet group과 SG를 한 번에 지정합니다. 다음 줄부터 완료까지 cluster와 writer를 주기적으로 조회합니다.

```bash
set -o pipefail
bash scripts/move.sh "$LAB_DIR/config.json" | tee "$LAB_DIR/rds-state.jsonl"
```

`api_accepted`는 요청 수락 시각입니다. 두 리소스가 `available`이고 목적지 subnet group 및 SG가 적용되면 `move_complete`가 찍힙니다. `same_endpoint`와 `same_resource`를 확인하면 같은 클러스터와 연결 문자열이 유지됐는지 알 수 있습니다. 별도 터미널에서 1단계 조회를 반복하면 이동 중에도 요청 결과를 볼 수 있습니다.

### 3. 복구, 오류 유형과 이벤트 대조

두 경로가 여러 번 `server_vpc=target`에서 같은 행을 읽으면 RDS 자체 상태와 앱 복구를 모두 확인한 것입니다.

```bash
bash scripts/get-app-logs.sh "$LAB_DIR/config.json" "$CMD_ID" > "$LAB_DIR/app.jsonl"
jq -c 'select(.result=="error") | {at,lane,stage,error,dns_vpc,generation,elapsed_ms}' "$LAB_DIR/app.jsonl"
jq -c 'select(.result=="ok" and .server_vpc=="target") | {at,lane,generation,marker}' "$LAB_DIR/app.jsonl" | head
cluster=$(jq -r .cluster "$LAB_DIR/config.json")
aws rds describe-events --source-type db-cluster --source-identifier "$cluster" \
  --duration 60 --query 'Events[].{at:Date,message:Message}' --output table
```

`stage=query`는 이미 쿼리를 실행할 수 있는 연결이 있던 시점의 실패입니다. `stage=connect`는 새 연결을 만들던 중의 실패입니다. 이동 전 마지막 성공과 이동 후 첫 성공 사이의 거리는 **관측된 성공 공백**입니다. 실패가 확인된 구간과 API가 처리 중이었던 구간을 따로 기록합니다.

관측이 끝나면 [실습 리소스 정리](setup.md#정리)에서 앱을 종료하고 최종 로그를 검증한 뒤 그림을 생성합니다.

## 실측 결과

2026년 11월 27일 버지니아에서 Aurora PostgreSQL 17.9와 Serverless v2 writer 한 대로 측정했습니다. 두 경로는 약 1초 간격으로 요청하고, 연결 오류가 난 경우 각 시도의 타임아웃 시간을 포함했습니다. 아래 시각은 UTC입니다.

| 관측 항목 | 기존 세션 재사용 `reuse` | 요청마다 새 세션 `fresh` |
| --- | --- | --- |
| 출발 VPC에서 마지막 성공 | 12:02:58.391 | 12:02:58.420 |
| 처음 관측한 실패 | 12:03:02.872 · 쿼리 오류 | 12:03:01.396 · 연결 타임아웃 |
| 대상 VPC에서 첫 성공 | 12:03:22.968 | 12:03:23.495 |
| 관측된 성공 공백 | **24.577초** | **25.075초** |
| 전체 실험의 실패 건수 | 54건 중 11건 | 54건 중 12건 |

기존 세션의 첫 오류 뒤에도 재연결 요청 10건이 타임아웃됐습니다. 신규 연결은 12건이 타임아웃됐습니다. 두 경로의 타임아웃에서 DNS가 계속 출발 VPC로 분류됐고, 복구된 연결은 같은 hostname을 다시 조회해 대상 VPC에 접속했습니다. `reuse`의 연결 세대는 1에서 2로 바뀌었고, 두 경로 모두 이동 전 생성한 `before-move` 행을 다시 읽었습니다.

| 제어 플레인 관측 | 실측 |
| --- | --- |
| CLI 요청부터 폴링에서 목적지 `available` 확인까지 | 42초 |
| RDS 이동 시작·완료 이벤트의 간격 | 21.153초 |
| 첫 대상 VPC 쿼리 | 폴링 완료 관측 이후 2.968~3.495초 |
| Cluster 식별자와 writer DNS | 이동 전후 동일 |

![이동 요청부터 복구까지 기존 세션과 신규 세션의 SQL 성공과 실패](../imgs/aurora-vpc-move-timeline.png)

회색 구간은 CLI에서 관측한 이동 처리 시간입니다. 점은 SQL 성공이고 X는 실제 실패한 요청입니다. 성공 공백은 앱 관점의 표본 간격을 포함합니다. CloudWatch의 `AWS/RDS` 1분 `DatabaseConnections` 표본에는 연결 수 1이 기록됐지만, 앱 로그에는 위 실패가 남았습니다. 짧은 중단을 보려면 분 단위 DB 지표와 초 단위 요청 로그를 함께 봅니다.

이 실행에서는 CloudWatch stdout 조회로 이동 중 결과를 추적했습니다. 최종 조회에서 빠진 요청 두 건은 SSM 명령의 직접 stdout으로 복원했고, 공개 증거 파일은 두 경로의 순번 1~54가 이어지는 것을 확인한 뒤 저장했습니다. [앱 JSONL](../observations/application.jsonl) · [관리 상태 JSONL](../observations/rds-state.jsonl) · [RDS 이벤트 JSONL](../observations/rds-events.jsonl)

## 부록. 실무에서 얻는 것

RDS 상태 폴링, DNS 응답, 애플리케이션 쿼리는 서로 다른 시계를 드러냅니다. 변경 전 resolver 캐시 정책과 풀의 손상된 세션 폐기 방식을 확인합니다. 쓰기 요청에 재시도를 적용한다면 먼저 중복 처리에 대한 안전성을 확인합니다. 이 실습은 단일 서버에서 약 1초 간격으로 읽었으므로 실험값을 다른 프로덕션의 허용 중단 시간으로 사용하지 않습니다.

## 참고 문서

1. [Aurora VPC 이동](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)
2. [Aurora RDS 이벤트](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/USER_Events.Messages.html)
3. [SSM의 CloudWatch Logs 출력](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-rc-setting-up-cwlogs.html)
