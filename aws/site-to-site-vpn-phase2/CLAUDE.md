# AWS Site-to-Site VPN

AWS와 on-premise 사이의 Site-to-Site VPN을 Transit Gateway로 실습하는 핸즈온이다. 구현은 끝났고, 저장소 전체 규칙은 [루트 AGENTS.md](../../AGENTS.md)를 따른다. 시나리오와 문서 목록은 [README.md](./README.md)에 있다.

## 구조

- `terraform/modules/aws_cloud/`: AWS 쪽
- `terraform/modules/on_prem/`: on-premise를 흉내 내는 VPC와 EC2
- Transit Gateway와 VPN 연결은 Terraform에 없다. [active-active-vpn.md](./active-active-vpn.md)를 따라 콘솔에서 만든다

## 지킬 조건

- 보안을 먼저 본다. on-premise에서 허용하지 않은 AWS 리소스에 닿을 수 있는 경로를 만들지 않는다.
- on-premise VPN appliance는 x86 AMI라 t3를 쓰고, 나머지 인스턴스는 비용 때문에 t4g를 쓴다.
