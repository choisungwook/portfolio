# Pod-level resources와 in-place Pod-level resize 핸즈온

Kubernetes v1.38에서 Stable이 된 Pod-level resources(`spec.resources`)와 in-place Pod-level resize를 kind 클러스터에서 실측하고, three.js 3D 자료로 cgroup 계층의 동작을 설명하는 핸즈온이다.

글로벌 규칙은 @../../AGENTS.md 를 따른다.

## knowledge

이 workspace의 결정 이유는 `knowledge/index.md`에 있다. 고치기 전에 읽고, 어긋나는 concept는 고치거나 지운다. 새로 얻은 결정과 절차는 같은 곳에 남긴다. 형식은 [.claude/rules/knowledge.md](../../.claude/rules/knowledge.md)를 따른다.
