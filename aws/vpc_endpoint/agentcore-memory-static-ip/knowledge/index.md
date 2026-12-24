---
okf_version: "0.3"
---

# Knowledge

STS와 AgentCore Memory의 public NLB 고정 IP 실험에서 유지할 설계 근거다.

* [PoC 범위를 S01·S05·S07로 줄인 뒤 S02·S06을 추가](decisions/2026-09-poc-scope-s01-s05-s07.md)
* [AWS 안의 CONNECT proxy는 권장 구성이 아니다](decisions/2026-09-no-connect-proxy-in-aws.md)
* [실습 hosted zone의 등록기관 NS 권한](topics/demo-akbun-com-delegation.md)
* [AWS API 연결 실습의 위치](decisions/2026-09-network-lab-location.md)
* [Terraform 관리 인증과 실험 인증 분리](decisions/2026-09-terraform-management-role.md)
* [클라이언트는 로컬 AWS 프로파일로 시작](decisions/2026-09-client-profile-principal.md)
* [public NLB 진입과 AWS 권한 분리](decisions/2026-09-public-nlb-ingress.md)
* [AWS 호스트명과 TLS 유지](decisions/2026-09-preserve-aws-hostname.md)
* [DNS 변경 불가와 인증 방식 분리](decisions/2026-09-separate-auth-from-routing.md)
* [자체 도메인 TLS 재암호화 직결(S06)은 opt-in 실험](decisions/2026-09-own-domain-tls-nlb-s06.md)

## 디렉터리

* [decisions/](decisions/index.md) - 작업 중 내린 의사결정과 그 이유 (ADR)
* [topics/](topics/index.md) - 핸즈온을 반복하며 얻은 도메인 통찰
* [references/](references/index.md) - 외부 자료의 저장소 내 사본
