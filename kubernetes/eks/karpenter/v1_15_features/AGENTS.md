# karpenter-v1-15-features

Karpenter v1.15의 노드 수리 개편(voluntary repair, reboot, terminate-first)을 kind와 KWOK provider로 재현하고, DRA 기반 GPU 프로비저닝을 EKS 기준으로 정리한 핸즈온이다.

글로벌 규칙은 @../../../../AGENTS.md 를 따른다.

## 상태

문서, manifest, 다이어그램까지 작성했고 실습 명령은 아직 실행하지 않았다. 기능 설명은 Karpenter `v1.15.3`(aws provider)과 `v1.15.1`(core) 소스의 preview 문서와 KWOK provider 코드를 기준으로 했다. 실습 결과 칸은 실행 후 실제 출력으로 채운다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../../../.claude/rules/knowledge.md)를 따른다.
