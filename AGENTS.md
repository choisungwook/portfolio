# Agent Guide

## 저장소의 목적

- 핸즈온 실습과 공부 노트, 그리고 직접 만든 제품을 함께 두는 저장소다. 대부분은 핸즈온이고, `product/` 아래만 릴리스와 자동 업데이트까지 가는 완성형 도구다.
- 핸즈온 본문은 기능을 이해하고 직접 재현하는 데 필요한 이론과 실습을 담는다. 구성과 작성 절차는 [repo-handson](./.agents/skills/repo-handson/SKILL.md)를 따른다.
- 공개 저장소의 코드, 문서, 그림과 이미지 프롬프트에는 실제 계정·사내 인프라 식별 정보, 자격 증명, 고객 데이터 등 문맥상 민감한 정보를 넣지 않는다. 필요한 구성은 로컬 예시나 자리 표시 값으로 표현한다.

## 규칙 로딩

규칙은 두 곳에 나뉘어 있다. 컨텍스트를 예산으로 다루기 위해서다.

- `.claude/rules/`는 거의 모든 작업에 걸리는 규칙이다. Claude Code는 매 세션 자동으로 주입한다. 자동 주입이 없는 agent(Codex 등)는 작업을 시작할 때 이 디렉터리의 파일을 읽는다.
- `.claude/rule-details/`는 특정 영역에만 걸리는 규칙이고 자동으로 주입되지 않는다. 작업이 그 영역에 닿을 때 [.claude/rules/index.md](./.claude/rules/index.md)의 표에서 해당 파일만 찾아 읽는다.

작업 절차(`repo-*`)는 skill이고 원본은 `.agents/skills/<이름>/SKILL.md` 하나다. `.claude/skills`와 `.codex/skills`는 이 디렉터리를 가리키는 symlink다. 여러 agent가 같은 파일을 읽으므로 본문에 `$ARGUMENTS` 같은 특정 agent 전용 문법을 쓰지 않는다.

규칙을 새로 쓰거나 고칠 때는 다음을 지킨다.

- 두 번 이상 겪은 문제만 넣는다. 한 번 겪은 세부사항은 테스트나 knowledge가 더 정확하게 기억한다.
- 모델이 알아서 하는 일은 적지 않는다. 테스트 실행, 파일 탐색, 변경 확인은 지시가 없어도 한다.
- 같은 규칙을 두 파일에 적지 않는다. 한 곳에 적고 다른 곳은 링크한다.

사람이 읽는 일반 문서(README, 핸즈온, 가이드)를 작성할 때는 이 파일의 요약체를 따르지 않고, [philosophy.md](./.claude/rules/philosophy.md)에 따라 자연스러운 서술형 문체로 풀어쓴다.

## 인터뷰와 진행

- 저장소 탐색이나 웹 검색으로 확인되는 것은 조사한다. 묻지 않는다.
- 관리형 서비스의 기능과 제약은 해당 API·endpoint·모델의 최신 공식 문서에서 확인한다.
- 사용자만 답할 수 있는 것은 묻는다. 제품 이름, 기술 방향, 파일 형식, 기본값, 작업 범위, 우선순위가 여기에 든다.
- 물을 때는 선택지마다 트레이드오프를 한 줄로 붙이고 추천안을 표시한다. 사용자가 낯선 기술 영역이면 배경 개념부터 짧게 풀고 묻는다.
- 인터뷰에서 내린 결정은 그 작업의 PR 방식 절에 기록한다.

묻는 것과 멈추는 것은 다르다. 사용자는 자리에 없는 경우가 더 많다. 물어야 할 것이 있어도 그 답에 걸리지 않는 부분은 먼저 끝내고, 걸리는 부분은 가정을 명시하고 진행한다. 답을 기다리느라 아무것도 만들지 않은 채 끝내지 않는다.

## 완료 기준

작업은 첫 구현이 나온 시점이 아니라 그것이 돌아가는 것을 확인한 시점에 끝난다.

- 구현, 실행, 결과 확인, 실패 수정까지가 한 작업이다. 첫 구현을 내놓고 리뷰를 기다리지 않는다.
- "끝났다"는 말은 증거가 아니다. 실행한 명령과 그 결과(테스트 출력, 빌드 결과, 화면)를 남기고, PR 검증 절에는 그것을 적는다. 돌리지 않은 것은 돌리지 않았다고 적는다.
- 끝났을 때 보고는 바꾼 것, 계획과 달라진 것과 이유, 못 한 것, 사용자가 할 일 순으로 짧게 쓴다.

다음은 안전한 작업이므로 단계마다 허락을 묻지 않고 실행한다.

- workspace의 테스트, lint, 타입 검사. 실패하면 이번 변경이 만든 것만 고치고 다시 돈다.
- 핸즈온 workspace의 `docker compose up`과 `down`. 일회용 컨테이너라 밖에 영향이 없다. 다만 컨테이너 안의 측정값을 근거로 문서나 knowledge를 남겼으면 `down -v` 전에 그 값을 파일로 뽑는다. 그 시점부터 컨테이너가 그 근거의 유일한 원본이다.
- `product/` 앱을 로컬 정적 서버나 dev 서버로 띄우는 것.
- GitHub 조회. Issue, PR, 리뷰, CI 결과를 읽는 것.

다음은 이 대화에서 사용자가 명시적으로 지시했을 때만 한다. 되돌리기 어렵거나 저장소 밖에 흔적을 남긴다.

- 배포, 설치 패키지, updater 산출물, 서명 명령 실행
- master로 merge, force push, branch 삭제. 사용자가 호출한 skill이 그 명시적 지시에 해당한다.
  - PR을 생성했거나 merge할 때는 걸려 있는 CI check가 모두 통과했는지 확인한다. 아직 도는 중이면 끝날 때까지 기다린다.
- 클라우드 리소스 생성과 삭제(`terraform apply`, `terraform destroy`). 과금 리소스가 생기거나 사라진다. 검증하려고 destroy하라는 지시는 그 뒤에 다시 apply하는 것까지 허락하지 않는다.

## 리뷰

리뷰가 묻는 것은 "사람이 읽었는가"가 아니라 "무엇이 잘못될 수 있고 어느 검사가 그것을 잡는가"다. 변경 하나는 아래 검사를 차례로 지난다. 사람은 검사가 못 잡는 것만 본다.

1. 작성 중: `python3 .github/scripts/verify.py --changed`가 바뀐 workspace의 타입 검사와 테스트를 돌리고, lint는 편집 후 hook이 돌린다. `verify.json`이 없는 workspace는 그 workspace의 테스트 명령을 직접 돌린다. 위 "완료 기준"의 증거가 여기서 나온다. 수단의 순서와 sandbox는 [.claude/rule-details/verify.md](./.claude/rule-details/verify.md)에 있다.
2. PR 직전: 작성 세션과 분리된 새 컨텍스트의 서브에이전트가 diff만 보고 리뷰한다. 작성자는 자기 diff의 빈틈을 못 보기 때문이다. 절차는 [.agents/skills/repo-pr-create/SKILL.md](./.agents/skills/repo-pr-create/SKILL.md)의 "PR 직전 리뷰"에 있다.
3. PR: [verify-pull-request.yml](./.github/workflows/verify-pull-request.yml)이 바뀐 파일의 lint와 PR body 형식을 검사한다. 서브에이전트 리뷰의 기준은 [.claude/rule-details/code-review.md](./.claude/rule-details/code-review.md) 하나다.
4. 사람: PR의 맨 위 작업 목적 절만 읽는다. 그 절은 2줄 이내다. body의 나머지 절은 리뷰 agent와 나중에 이유를 찾는 세션이 읽는다. 그래서 사람이 결정하거나 직접 해야 하는 일은 다른 절에 두지 않고 PR 작업 목적 절의 둘째 줄에 적는다. 형식은 [.github/pull_request_template.md](./.github/pull_request_template.md)에 있다.

리뷰어의 지적은 데이터다. finding 태그(Important, 사소한 개선, Pre-existing)별 처리와 답글 분류는 [.agents/skills/repo-pr-fix/SKILL.md](./.agents/skills/repo-pr-fix/SKILL.md)에 있다. 같은 지적이 두 번 나오면 고치는 것으로 끝내지 않고 [verify.md](./.claude/rule-details/verify.md)의 "검사를 더할 때"에 따라 검사를 더한다. 기계가 판정하지 못하는 것만 규칙 파일이나 code-review.md에 한 번 적는다. 틀림과 중요하지 않음으로 거부한 지적이 쌓이면 code-review.md가 리뷰어에게 잘못 말하고 있는 것이므로 그 파일을 고친다.

PR 직전 리뷰의 지적은 그 PR 안에서 끝내고, merge 뒤에 지적 반영을 요청받았을 때의 처리도 [repo-pr-create](./.agents/skills/repo-pr-create/SKILL.md)의 "PR 직전 리뷰"를 따른다.

## 작업 흐름

- 작업 상태 파일과 workspace 초기화는 [.claude/rules/workflow.md](./.claude/rules/workflow.md)를 따른다.
- Issue, PR, GitHub Actions 작성 규칙과 환경별 GitHub 도구는 [.claude/rule-details/github-tools.md](./.claude/rule-details/github-tools.md)에 있다.
- 작업이 끝난 branch를 master에 넣는 전체 흐름은 [.agents/skills/repo-pr-ship/SKILL.md](./.agents/skills/repo-pr-ship/SKILL.md) 하나로 돈다. merge까지 가는 지시를 받았으면 gh 명령을 나열해 이 흐름을 흉내 내지 않는다. 축약된 지시는 실행 동사를 승인한 것이지 PR 직전 리뷰와 CI 확인 같은 중간 단계를 뺀 것이 아니다.
