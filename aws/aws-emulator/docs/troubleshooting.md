# Troubleshooting

실습 중 실제로 겪은 문제와 해결 방법입니다.

## `uv run`이 `No interpreter found at path`로 실패함

- 증상: `uv run app/order_flow.py`가 `error: No interpreter found at path '3.12.1/envs/jwt'`로 끝납니다.
- 원인: 홈 디렉터리의 `.python-version`이 지워진 pyenv 가상환경을 가리키고, uv가 그 파일을 따릅니다.
- 해결: 그 셸에서만 `export UV_PYTHON=3.13`처럼 설치된 Python을 지정합니다. 스크립트는 `requires-python = ">=3.12"`라 3.12 이상이면 됩니다.

## emulator 호출이 `InvalidClientTokenId`로 실패함

- 증상: `aws sts get-caller-identity`가 `The security token included in the request is invalid.`를 돌려줍니다.
- 원인: 셸에 `AWS_PROFILE`이나 `AWS_ACCESS_KEY_ID`가 남아 실제 자격 증명으로 서명했습니다. 환경 변수가 credentials 파일보다 우선합니다.
- 해결: `source emulator.env`를 다시 실행합니다. 이 파일이 실제 자격 증명 변수를 지웁니다.

## 재시작 후 앞에서 만든 리소스가 없음

- 원인: emulator는 상태를 메모리에만 둡니다. `docker restart`나 `docker stop`에서 모두 사라집니다.
- 해결: 정상 동작입니다. 상태가 필요한 테스트는 같은 emulator 실행 안에서 준비부터 다시 합니다.

## evaluation suite 의존성 설치가 너무 큼

- 증상: `uv sync --locked --extra checks`가 `aws-cdk-lib`, `kubernetes`, `opensearch-py` 같은 큰 패키지를 받습니다.
- 원인: `checks` extra는 29,676개 fidelity test 전체가 import하는 패키지 목록입니다.
- 해결: 테스트 하나만 돌릴 때는 `uv run fidelity-tests-runner requirements <파일>`로 그 테스트가 쓰는 도구만 확인해 설치합니다. 이 핸즈온은 러너를 실행하지 않고 공개 점수 파일로 분석했습니다.

## Lambda가 권한 오류 대신 `ResourceNotFoundException`을 냄

- 증상: 테이블을 만들자마자 함수를 호출하면, 실행 역할에 권한이 없는데도 `PutItem`이 `ResourceNotFoundException: Requested resource not found`로 실패합니다.
- 원인: `create-table` 직후 테이블은 `CREATING` 상태입니다. v1.0.1046에서는 이때 리소스 존재 확인이 IAM 평가보다 먼저 실패했습니다. 테이블이 `ACTIVE`가 된 뒤 같은 호출은 `AccessDeniedException`이 됐습니다.
- 해결: `aws dynamodb wait table-exists --table-name <테이블>`로 `ACTIVE`를 기다린 뒤 함수를 호출합니다. Terraform과 SAM은 생성 완료를 기다리므로 이 문제가 없습니다.

## C 확장이 들어간 패키지가 emulator Lambda에서만 import되지 않음

- 증상: zip에 `orjson` 같은 패키지를 넣으면 `No module named 'orjson.orjson'`으로 실패합니다. 함수 아키텍처를 `arm64`로 바꾸고 aarch64 wheel을 넣어도 같습니다.
- 원인: emulator의 Lambda는 emulator 바이너리에 내장된 CPython으로 실행되며, 컴파일된 확장 모듈(`.so`)을 불러오지 못합니다. 순수 Python 패키지(`requests`)는 정상입니다.
- 해결: emulator의 한계이므로 코드를 고치지 않습니다. 이런 함수는 실제 AWS 개발 계정에서 검사합니다([시나리오 8 부록](8-lambda-code-errors.md#부록-실무에서-얻는-것)).

