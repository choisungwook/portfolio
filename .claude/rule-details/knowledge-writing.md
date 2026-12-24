# Knowledge 작성 규칙

`knowledge/` 번들에 concept를 추가, 수정, 삭제할 때 읽는다. 언제 읽고 언제 기록하는지는 [knowledge.md](../rules/knowledge.md)에 있다.

번들은 Open Knowledge Format(OKF) 0.3을 따른다. 스펙 원문은 [templates/okf-spec-0.3.md](../../templates/okf-spec-0.3.md)에 사본으로 하나만 있다. 번들마다 복사하면 사본 수십 개가 push 전 검사 용량(1.5MB)을 넘기므로 복사하지 않는다. 이 규칙 파일만으로 기록에 충분하며, 형식이 모호할 때만 스펙 사본을 참조한다.

## 어디에 기록하는가

작업한 디렉터리 안의 `knowledge/`에 기록한다. 핸즈온이면 그 주제 디렉터리, product면 그 product 디렉터리다. workspace는 각각 독립이므로 지식도 그것을 쓰는 코드 옆에만 남는다. 루트에는 `knowledge/`를 두지 않는다.

[templates/knowledge/](../../templates/knowledge/index.md)는 형식 템플릿이다. 새 workspace를 만들거나 첫 concept를 쓸 때 복사해 그 workspace의 `knowledge/`로 쓰고, 예시 줄을 실제 항목으로 바꾼다. 빈 디렉터리와 빈 `index.md`는 만들지 않는다. 읽을 것이 없는데도 agent가 열어 보기 때문이다.

## 무엇을 기록하는가

| 디렉터리 | 대상 | type |
| --- | --- | --- |
| `knowledge/decisions/` | 이후 작업에도 영향을 주는 의사결정과 이유. product의 아키텍처 결정도 여기에 둔다 | `Decision` |
| `knowledge/playbooks/` | 두 번 이상 반복된 작업 절차 | `Playbook` |
| `knowledge/topics/` | 여러 핸즈온을 관통하는 도메인 통찰 | `Topic` |
| `knowledge/references/` | 외부 자료의 저장소 내 사본 | `Reference` |

일부 product에 있는 `adr/`는 `knowledge/`를 쓰기 전의 결정 기록이다. 읽기만 하고 새 결정을 추가하지 않는다. `adr/`의 결정이 바뀌면 그 파일을 고치지 않고 `knowledge/decisions/`에 새 결정을 쓰고 `adr/`의 해당 파일은 지운다. 결정은 그대로인데 일부 사실만 바뀌었으면 그 문장을 고치거나 대체한 결정의 링크를 단다. `wiki/`는 결정이 아니라 현재 구조와 개발 절차를 설명하는 문서라 그대로 쓴다.

기록하지 않는 것:

- 코드, git history, 핸즈온 문서가 이미 기록하는 내용
- 이번 작업에만 유효한 일회성 정보와 대화 맥락
- `.claude/rules/`나 `.claude/rule-details/`에 이미 규칙으로 존재하는 내용 (규칙의 "이유"는 decision으로 기록할 수 있다)

## Concept 작성 형식

모든 concept는 YAML frontmatter로 시작하며 `type`은 필수다.

frontmatter 형식:

```yaml
---
type: Decision            # 필수. Decision | Playbook | Topic | Reference
title: 한 줄 제목
description: 한 문장 요약
tags: [kubernetes, workflow]
generated: { by: claude-code/claude-opus-5-5, at: 2026-07-10T00:00:00Z }
sources:                  # 근거가 있을 때만
  - id: okf-spec
    resource: /references/foo.md   # bundle root 기준
    title: 외부 자료 사본
---
```

frontmatter 규칙:

- `generated`는 내용을 마지막으로 의미 있게 바꾼 주체와 시각이다. 내용을 고칠 때마다 함께 갱신한다.
- `by`는 actor 형식으로 쓴다. agent는 `<도구>/<모델>`, 사람은 `human:<id>`, 자동화는 `process:<id>`다.
- `verified`는 사람이 내용을 확인했을 때만 `{ by: human:<id>, at: ... }`로 붙인다. agent가 자기 글에 붙이지 않는다. 신뢰 등급이 이 값의 `human:` 접두사로 정해지기 때문이다.
- 0.3부터 `verified.at`이 `generated.at`보다 이르면 그 확인은 신뢰 등급에 반영되지 않는다. 사람이 확인한 concept의 내용을 고치면 `generated`만 갱신되므로 등급이 내려간다. 다시 확인받기 전까지 그 상태로 둔다.
- 더 이상 맞지 않지만 링크 때문에 남겨야 하는 concept는 `status: deprecated`로 표시하고, 대체하는 concept가 있으면 `superseded_by`에 그 경로를 적는다. 그 외에는 `status`를 생략한다(생략하면 `stable`).
- 시각은 UTC offset을 붙인 ISO 8601로 쓴다. 예: `2026-07-10T00:00:00Z`
- 경로 값(`sources[].resource`, `superseded_by` 등)은 번들 안 파일이면 bundle root 기준으로 `/`를 붙여 쓰고, 번들 밖 workspace 파일이면 그 concept 파일 기준 상대 경로(예: `../../terraform/iam.tf`)로 쓴다. 번들 밖 경로는 스펙상 external이라 OKF 소비자는 따라가지 않고 출처 기록으로만 본다. 0.3부터 `/`가 없는 경로는 그 파일이 있는 디렉터리 기준으로 해석되기 때문이다.

본문 규칙:

- Decision은 `## 결정`과 `## 이유` 섹션을 쓴다.
- 외부 근거(PR, 블로그, 공식 문서)는 본문 목록이 아니라 frontmatter `sources`에 남긴다. 특정 문장의 근거는 `[^id]` 각주로 달고 라벨을 `sources[].id`와 맞춘다.
- 관련 concept는 markdown 상대 링크로 연결한다. 링크 대상이 아직 없어도 괜찮다.
- 외부 웹 링크에 의존하지 않는다. agent가 다시 읽어야 할 외부 자료는 `knowledge/references/`에 사본으로 저장하고 `sources[].resource`에 그 경로(예: `/references/foo.md`)를 쓴다. 외부 URL은 provenance 기록용으로만 `sources[].resource`에 남긴다.
- 번들 `index.md`의 `okf_version`은 `"0.3"`처럼 따옴표로 감싸 문자열로 적는다.
- 0.1 형식인 `timestamp`와 본문 `## Citations`는 쓰지 않는다. 0.3 스펙 §12.1이 이 둘의 대체 해석을 `okf_version` 0.2 이하 번들에만 허용해서, `"0.3"` 번들에서는 소비자가 무시할 수 있기 때문이다.
- 분량은 A4 반 장 이내로 짧게 쓴다.

## 기록 후 갱신할 목록

concept를 추가, 수정, 삭제하면 `index.md`의 `* [제목](경로) - 한 문장 요약.` 줄도 함께 고친다. concept가 있는 디렉터리에 `index.md`가 있으면 그 파일을, 없으면 번들의 `knowledge/index.md`를 고친다. `index.md`에는 목록만 두고 이 규칙을 다시 적지 않는다.

`log.md`는 쓰지 않는다. 무엇을 언제 바꿨는지는 git history에 있다.

## 파일명 규칙

- 소문자, 하이픈 구분. decision은 `YYYY-MM-<주제>.md` 형식을 사용한다.
- `index.md`와 `log.md`는 예약 파일명이므로 concept 이름으로 쓰지 않는다.
