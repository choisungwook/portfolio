# CodeBuild 기반 GitHub Actions runner

private subnet의 CodeBuild를 GitHub Actions runner로 써서, 내부망 Nexus에만 있는 라이브러리로 Spring Boot를 Maven 빌드하는 핸즈온이다. 구현은 끝났고, 저장소 전체 규칙은 [루트 AGENTS.md](../../../AGENTS.md)를 따른다.

## 구조

- `terraform/`: VPC, Nexus EC2, public과 private ALB, Route53, CodeBuild. Nexus 쪽 리소스는 `terraform/_modules/`에 있다
- `applications/java_modules/welcome-lib/`: Nexus에 올리는 예제 라이브러리
- `applications/springboot_app/codebuild/`: 그 라이브러리를 받아 빌드하는 Spring Boot 앱

## 지킬 조건

- CodeBuild는 Nexus에 내부 도메인과 private ALB로만 접근한다. public 경로로 바꾸면 이 핸즈온의 의미가 사라진다.
- public ALB는 로컬 PC에서 라이브러리를 올릴 때만 쓰고, security group으로 접근 IP를 제한한다.
- EC2는 SSH key 없이 SSM으로 접속한다.
- 문서에 도메인을 적을 때는 `nexus.example.com`을 쓴다.
