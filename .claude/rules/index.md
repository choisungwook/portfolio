# 규칙 인덱스

이 파일과 같은 디렉터리의 규칙은 매 세션 자동으로 주입된다. 나머지 규칙은 [.claude/rule-details/](../rule-details/)에 있고 자동으로 주입되지 않는다. 작업이 아래 표의 영역에 닿을 때 그 행의 파일을 읽는다. 한 작업이 여러 행에 걸리면 걸린 파일을 전부 읽는다.

## 조건부 규칙

| 파일 | 읽는 시점 |
|---|---|
| [github-tools.md](../rule-details/github-tools.md) | Issue, PR, 리뷰, merge 등 GitHub를 건드릴 때, `.github/workflows/`를 만들거나 고칠 때 |
| [docs.md](../rule-details/docs.md) | 핸즈온 문서(`docs/`, `README.md`)를 쓰거나 고칠 때 |
| [product.md](../rule-details/product.md) | `product/` 아래 파일을 만들거나 고칠 때, 웹앱과 데스크톱 앱 화면을 검증할 때 |
| [tauri.md](../rule-details/tauri.md) | `src-tauri/`가 있는 workspace를 건드릴 때, 새 데스크톱 앱의 스택을 정할 때 |
| [electron.md](../rule-details/electron.md) | Electron workspace(`src/main/`, preload)를 건드릴 때 |
| [terraform.md](../rule-details/terraform.md) | `.tf` 파일을 만들거나 고칠 때 |
| [kubernetes.md](../rule-details/kubernetes.md) | `manifests/` 아래 YAML을 만들거나 고칠 때 |
| [python.md](../rule-details/python.md) | `.py` 파일을 만들거나 고칠 때 |
| [verify.md](../rule-details/verify.md) | 코드를 고친 뒤 검증할 때, `verify.json`·lint 규칙·검사 스크립트를 더하거나 고칠 때, sandbox 설정을 건드릴 때 |
| [knowledge-writing.md](../rule-details/knowledge-writing.md) | `knowledge/`의 concept를 추가, 수정, 삭제할 때 |
| [code-review.md](../rule-details/code-review.md) | PR 직전 서브에이전트 리뷰를 하거나 리뷰 comment를 분류할 때 |

## 항상 주입되는 규칙

| 파일 | 대상 |
|---|---|
| [philosophy.md](philosophy.md) | 글쓰기 철학. 모든 문서의 상위 규칙 |
| [markdown.md](markdown.md) | Markdown 헤더와 코드블록 |
| [knowledge.md](knowledge.md) | `knowledge/` 지식 번들을 읽고 기록하는 시점 |
| [workflow.md](workflow.md) | workspace 초기화, 작업 상태 파일 |
