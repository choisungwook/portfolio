---
okf_version: "0.3"
---

# Knowledge

AWS Network Firewall egress filtering 핸즈온의 결정 이유와 실측.

- [firewall은 NAT 앞에 두고, app subnet은 VPC 모듈 밖에서 AZ별 route table로 만든다](decisions/2026-10-firewall-before-nat.md)
- [route 전환 시 열린 연결은 유지됐지만, 비대칭 구간의 새 연결은 실패했다](topics/route-cutover-existing-flows.md)

## 디렉터리

- [decisions/](decisions/index.md) - 작업 중 내린 의사결정과 그 이유 (ADR)
- [topics/](topics/index.md) - 핸즈온을 반복하며 얻은 도메인 통찰
