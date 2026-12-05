---
type: Topic
title: emulator의 Lambda는 내장 CPython이라 순수 Python 오류와 권한 오류는 잡지만 C 확장은 못 돌린다
description: v1.0.1046에서 확인한 Lambda 실행 방식과, 배포 전 검사로 믿을 수 있는 범위
tags: [aws-emulator, lambda, sam, terraform]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-05T00:00:00Z }
---

2026-12-05, emulator v1.0.1046(2026.12.04) 실측. 상세는 [8-lambda-code-errors.md](../../docs/8-lambda-code-errors.md), [9-lambda-deploy-sam-terraform.md](../../docs/9-lambda-deploy-sam-terraform.md).

- 핸들러는 실제 Lambda 컨테이너가 아니라 emulator 바이너리 안의 CPython 3.12.0(`sys.executable`이 `/usr/bin/aws-emulator`)에서 돈다. 함수 안 boto3도 emulator가 제공하며 버전이 `1.0.0`으로 나온다.
- 순수 Python 패키지(`requests`)는 import되고, C·Rust 확장(`orjson`)은 x86_64, arm64 wheel 모두 실패한다. 이 실패는 실제 Lambda에서는 생기지 않으므로 emulator 검사의 false failure로 본다.
- 실행 역할의 identity 정책을 평가한다. 정책 없는 역할의 `PutItem`이 실제 AWS와 같은 형식의 `AccessDeniedException`으로 거부됐다. 단 테이블이 `CREATING`이면 IAM보다 `ResourceNotFoundException`이 먼저 나온다.
- `Runtime.HandlerNotFound`, `Runtime.ImportModuleError`, `Sandbox.Timedout`이 실제 Lambda와 같은 errorType으로 나와, 배포는 성공했지만 함수가 깨진 상태를 잡는 검사로 쓸 수 있다.
- SAM의 `Transform: AWS::Serverless-2016-10-31`과 정책 템플릿(`DynamoDBWritePolicy`), `--resolve-s3`의 관리 스택까지 emulator의 CloudFormation이 처리했다. `sam deploy`는 첫 배포 45.9초 중 대부분이 CLI의 5초 간격 이벤트 조회 대기다.
- 오류 재현 스위치는 코드 수정 대신 SAM 파라미터(`HandlerName`)와 Terraform 변수(`package_only_app_py`)로 두었다. 같은 템플릿으로 고장과 복구를 오가며 결과만 비교하기 위해서다.
