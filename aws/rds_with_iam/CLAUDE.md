# RDS IAM 인증

DB password 대신 IAM auth로 Aurora MySQL과 PostgreSQL에 접속하는 핸즈온이다. 구현은 끝났고, 저장소 전체 규칙은 [루트 AGENTS.md](../../AGENTS.md)를 따른다. 독자는 RDS는 알지만 IAM auth는 처음이다.

## 구조

- `terraform/`: Aurora, EC2, IAM. 비용을 줄이려고 default VPC와 public subnet을 쓴다
- `app/springboot/iam-auth/`: IAM auth로 접속하는 Spring Boot 앱
- `scripts/exist_user/`: 기존 DB 계정을 IAM auth로 전환하는 스크립트
- `docs/`: 핸즈온 문서

## 지킬 조건

- RDS와 EC2의 외부 inbound는 내 IP로 제한한다. public subnet에 있어서 이 제한이 네트워크 경계다.
- EC2는 SSH key 없이 SSM으로 접속한다.
