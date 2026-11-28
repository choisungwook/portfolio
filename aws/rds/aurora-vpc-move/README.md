# Aurora PostgreSQL의 VPC 이동

Aurora writer를 다른 VPC로 옮기면서 같은 애플리케이션이 기존 DB 연결과 새 연결에서 겪는 요청 실패를 비교합니다.

| 순서 | 문서 | 다루는 내용 |
| --- | --- | --- |
| 1 | [기능 지도와 이론](docs/1-theory.md) | 11월 19일 출시, 일반 RDS와의 차이, 네트워크 변경과 연결의 관계 |
| 준비 | [환경 생성과 정리](docs/setup.md) | Aurora Serverless v2, 기본 VPC, VPC peering, 비용, 리소스 삭제 |
| 2 | [애플리케이션 요청으로 중단 시간 관찰](docs/2-app-outage.md) | 기존 연결과 새 연결, RDS 이벤트, CloudWatch 로그, 데이터 확인 |
| 부록 | [문제 해결](docs/troubleshooting.md) | 접근 경로, 로그 수집 지연, Terraform 상태 |
