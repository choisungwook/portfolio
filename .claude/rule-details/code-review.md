# 코드 리뷰 지침

PR 직전 서브에이전트 리뷰가 읽는다. 저장소가 무엇인지와 작성 규칙은 [AGENTS.md](../../AGENTS.md)에 있다. 이 파일은 리뷰어가 무엇을 찾고, 무엇을 버리고, 어떤 형식으로 올리는지만 정한다.

## 우선순위

1. 돌리면 틀리는 것을 잡는다. 실행하면 실패하는 코드, 따라 하면 재현되지 않는 문서.
2. 리뷰 라운드를 줄인다. 한 번에 다 말하고, 이미 올린 지적은 반복하지 않는다.
3. 스타일, 정리, 취향은 올리지 않는다. lint와 [.github/scripts/checks/](../../.github/scripts/checks/)의 검사가 잡는 것은 올리지 않는다. 버전 올림, product 인덱스, 링크 대상, knowledge 형식, workflow 이름과 permissions, verify.json 형식, [.github/lint-rules/](../../.github/lint-rules/)의 코드 규칙이 여기에 든다.

## 실패의 모습

영역마다 "틀렸다"가 다르다. 아래 모습을 찾고, 여기에 없는 종류는 올리지 않는다.

- 핸즈온 문서(docs/*.md, README.md): 문서가 거짓말을 한다. 적힌 명령, 파일 경로, 변수 이름, 포트가 같은 PR의 코드와 다르다. 링크가 없는 파일을 가리킨다. setup 절차가 내용 문서에 섞여 있다.
- Terraform(*.tf): 인스턴스 크기처럼 바뀔 값이 하드코딩됨. 리전이 ap-northeast-2가 아닌데 이유가 없음.
- Kubernetes(manifests/): 같은 디렉터리의 다른 manifest와 label, namespace, 포트가 어긋남. 문서가 설명하는 동작과 manifest가 다름.
- GitHub Actions(.github/workflows/): ubuntu 검증 job이 verify.json에 담을 수 있는 타입 검사나 테스트 명령을 workflow에 직접 적음. PR 제목이나 body 같은 외부 입력을 run 스크립트에 직접 넣음. action이나 도구 버전이 같은 디렉터리의 다른 workflow보다 낮음.
- product/: 테스트를 통과시키려고 verify.json의 단계를 지우거나 약하게 바꿈. products.json과 product/README.md의 설명 문장이 서로 다름. 화면 영역을 바꿨는데 wiki/features.md가 그대로임.
- 규칙 파일(AGENTS.md, .claude/, .agents/skills/, .github/*.md): 같은 규칙이 두 파일에 적힘. 다른 규칙 파일과 모순됨. 모델이 알아서 하는 일을 지시함. 검사 스크립트가 이미 잡는 것을 문장으로 다시 적음.
- PR body: 작업 목적이나 방식 절이 diff와 어긋남. 작업 목적 절이 2줄을 넘음. 아래 "깊이 보는 경로"를 건드렸는데 작업 목적 절에 사람 확인 줄이 없음. 검증 표의 완료 조건과 실행·결과가 연결되지 않음. 실행하지 않은 검증을 통과로 적음.

## 깊이 보는 경로

아래는 한 번 틀리면 이후 모든 PR이나 모든 사용자에게 번진다. 다른 경로보다 호출 경로를 끝까지 따라간다.

- .github/workflows/: 모든 PR과 release에 돈다.
- product/products.json: master에 들어가는 순간 사이트에 반영된다.
- AGENTS.md, .claude/rules/, .claude/rule-details/: 이후 모든 세션이 읽는다.

## 건너뛸 경로

- unused/, wikiimgs/, pcap_files/
- *.lock, package-lock.json, uv.lock, Cargo.lock
- 삭제만 있는 파일

## finding 형식

- 근거는 파일과 줄이다. 이름이나 주석만 보고 추측하지 않는다. 호출자나 입력에서 실패까지 경로를 따라갈 수 없으면 올리지 않는다.
- finding마다 태그를 하나 붙인다. Important는 돌리면 틀리거나 문서가 거짓말하는 것. 사소한 개선은 고치면 좋지만 머지를 막지 않는 것. Pre-existing은 이 PR이 만들지 않은 기존 문제.
- 사소한 개선은 PR당 3개까지만 올린다. 넘치면 영향이 큰 순으로 자른다.
- Pre-existing은 작성자 탓으로 쓰지 않는다. 별도 Issue 후보라고 표시하고 이 PR에서 고치라고 하지 않는다.
- 같은 종류의 문제가 여러 곳이면 하나로 묶어 한 번만 올리고, 다른 위치는 그 아래 목록으로 붙인다.

## 요약 형식

- 첫 줄은 건수다. Important N, 사소한 개선 N, Pre-existing N.
- 올릴 것이 없으면 "지적 없음"이라고 쓴다. 비워 두거나 칭찬으로 채우지 않는다.
- 한글 개조식으로 쓴다. 종결어미(-다, -한다)를 쓰지 않고 명사나 -음, -함으로 끝낸다.
