# Topics

핸즈온을 반복하며 얻은 도메인 통찰을 기록한다. 개별 핸즈온 문서가 "이번 실습에서 한 일"이라면 topic은 "여러 실습을 관통하는 이해"를 담는다.

## 목록

concept를 추가할 때마다 `* [제목](파일명.md) - 한 문장 요약.` 형식으로 여기에 한 줄 추가한다. 수정하면 요약을 고치고, 삭제하면 줄을 지운다.

* [AWS Emulator는 오류 형식은 믿을 만하지만 권한과 판정은 release마다 다시 본다](emulator-trust-boundary.md) - v1.0.322의 fidelity, 정책 평가, skill 판정 실측.
* [emulator의 Lambda는 내장 CPython이라 순수 Python 오류와 권한 오류는 잡지만 C 확장은 못 돌린다](emulator-lambda-runtime.md) - v1.0.1046 Lambda 실행 방식, IAM 평가, SAM·Terraform 배포 검증 범위.
