# Decisions

## 목록

* [컨테이너에 로컬 자격 증명을 넣지 않고 컴포넌트마다 IAM role을 둔다](2026-09-iam-role-per-component.md) - 로컬 profile은 terraform과 CLI 조회에만, 수집기·Grafana·AMG는 각자 role로 서명한다.
