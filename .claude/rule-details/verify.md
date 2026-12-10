# 검증 규칙

변경이 맞는지는 아래 순서의 수단으로 확인한다. 위 단계로 잡을 수 있는 문제를 아래 단계에 맡기지 않는다. 규칙 문장은 맨 아래다. 어느 도구도 판정하지 못하는 것만 문장으로 남긴다.

| 순서 | 수단 | 이 저장소에서 놓이는 곳 |
|---|---|---|
| 1 | 구조: 타입, 모듈 경계, 죽은 코드 삭제 | 각 workspace의 소스. 저장소 전체 변환은 `ast-grep run`(구문 트리 편집)으로 한다 |
| 2 | 정적 분석: 타입 검사, lint, 사용자 정의 규칙 | `verify.json`의 `static` 단계, [sgconfig.yml](../../sgconfig.yml)과 `.github/lint-rules/`, `.github/scripts/checks/` |
| 3 | 테스트: 통합, 속성 기반, 모델 기반, 뮤테이션 | `verify.json`의 `test` 단계. 오래 걸리는 것은 `tier: full` |
| 4 | 형식 기법: SMT 증명 | `verify.json`의 `formal` 단계 |
| 5 | 런타임: 어서션, 불변식, 기록과 재생 | 제품 코드. 생성 기반 테스트는 실패 시 seed를 출력해 같은 입력을 재생한다 |
| 6 | 피드백 루프 | [verify.py](../../.github/scripts/verify.py), PostToolUse hook, `verify-*.yml` |
| 7 | 판단 | `.claude/rules/`, `.claude/rule-details/`, 서브에이전트 리뷰 |

## 실행

product를 고쳤으면 그 product의 검증을 돌린다. 로컬, 클라우드 세션, CI가 같은 명령을 쓴다.

바뀐 파일이 속한 workspace의 fast 단계를 돌리는 명령:

```bash
python3 .github/scripts/verify.py --changed
```

뮤테이션 테스트처럼 오래 걸리는 단계까지 돌리는 명령:

```bash
python3 .github/scripts/verify.py product/<이름> --tier full
```

- 단계는 `product/<이름>/verify.json`에 있다. 형식은 [verify_manifest.py](../../.github/scripts/verify_manifest.py)가 정하고, 틀리면 읽는 시점에 거부한다.
- `node`에 적은 major가 PATH의 node와 다르면 실행기가 npm registry에서 그 버전을 받아 쓴다. 버전 관리자를 따로 설치하지 않는다.
- ubuntu에서 도는 검증 job은 도구 설치와 `verify.py` 호출만 한다. 타입 검사와 테스트 명령을 workflow에 직접 적으면 로컬과 CI가 다른 것을 돌린다. OS matrix job, 바이너리 빌드, PR의 base가 필요한 검사(taskq changelog)처럼 `verify.json`에 담을 수 없는 것만 workflow에 남긴다.
- 직접 준 경로에 `verify.json`이 없거나 조건에 맞는 단계가 없으면 실패로 끝난다. `--changed`는 manifest가 없는 곳의 변경을 건너뛰므로, 그때의 통과는 검증한 것이 없다는 뜻이다. lint는 이 명령이 아니라 편집 후 hook과 `verify-pull-request.yml`이 돌린다.
- `verify.json`이 없는 product는 [verify-baseline.json](../../.github/scripts/checks/verify-baseline.json)에 있다. 그 product를 고칠 때 manifest를 만들고 목록에서 지운다. 목록에 새로 더하지 않는다.

## 샌드박스

검증 단계가 실수로 실제 계정이나 사용자 데이터에 닿지 않게 하는 장치는 세 겹이고, 환경마다 담당이 다르다.

| 겹 | 로컬 | 클라우드 세션 | CI |
|---|---|---|---|
| 단계의 환경: 자격 증명 환경 변수 제거, 빈 HOME | `verify.py` | `verify.py` | `verify.py` |
| 명령의 파일·네트워크 범위 | `.claude/settings.json`의 `sandbox`(macOS Seatbelt, Linux bubblewrap) | 컨테이너와 환경의 네트워크 정책 | runner와 workflow의 `permissions` |
| 도구 버전 | `verify.json`의 `node`, 명령에 적은 버전(`uvx --with z3-solver==…`) | 같음 | 같음 + workflow의 setup 단계 |

- 테스트는 fake로 돌고 자격 증명과 네트워크 없이 통과해야 한다. `verify.py`에서 실패하고 손으로 돌리면 통과하는 테스트는 실제 HOME이나 자격 증명에 기대고 있는 것이다. 단계를 약하게 고치지 않고 테스트를 고친다.
- 로컬 sandbox는 `docker`, `gh`, `terraform`, `kubectl`, `aws`를 제외한다. 이 도구들은 sandbox의 proxy나 socket 제한과 맞지 않아 밖에서 돌고, 평소의 permission 확인을 거친다.
- 클라우드 세션은 github.com의 release 파일을 받지 못한다. 새 도구는 npm registry나 PyPI로 받을 수 있는 것을 고른다. 형식 기법에 TLC 대신 Z3를 쓰는 이유다.
- 클라우드 세션은 시작할 때 [session-start.sh](../hooks/session-start.sh)가 `.githooks`를 켠다.

## 검사를 더할 때

같은 문제를 두 번 겪었으면 위 표에서 그 문제를 잡을 수 있는 가장 위 단계에 검사를 더하고, 같은 내용을 말하던 규칙 문장은 지운다.

- 특정 코드 모양을 금지하는 것은 `.github/lint-rules/`에 ast-grep 규칙으로 쓰고 `.github/lint-rule-tests/`에 valid와 invalid 예시를 함께 둔다.
- 파일 사이의 일치(인덱스, 버전, 링크)는 `.github/scripts/checks/`에 스크립트로 쓴다.
- 손으로 고른 예시로는 빠지는 입력이 있으면 속성 기반 테스트로, 순서에 따라 깨지는 상태가 있으면 모델 기반 테스트로 쓴다. [akbun-taskq의 테스트](../../product/akbun-taskq/workspace/test/property-claim-model.test.ts)가 참고 구현이다.
- 새 테스트가 버그를 잡는지는 뮤테이션 테스트나, 지키는 조건을 일부러 뺀 변형이 실패하는지로 확인한다.
