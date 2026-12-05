# Knowledge Update Log

concept를 추가·수정·삭제할 때마다 오늘 날짜 섹션을 맨 위에 만들고 한 줄 남긴다. 구분은 `**Creation**`, `**Update**`, `**Deletion**`이다.

## 2026-12-05

* **Creation**: [emulator의 Lambda는 내장 CPython이라 순수 Python 오류와 권한 오류는 잡지만 C 확장은 못 돌린다](topics/emulator-lambda-runtime.md) 실측 기록. Lambda 배포 전 검사를 emulator에 어디까지 맡길지 판단하게 한다.

## 2026-11-29

* **Update**: [AWS Emulator는 오류 형식은 믿을 만하지만 권한과 판정은 release마다 다시 본다](topics/emulator-trust-boundary.md)에 v1.0.823 재측정 결과 추가. `TagMFADevice`가 501에서 404 NoSuchEntity로 바뀌어 오류 7건이 모두 일치했다.
* **Update**: 같은 concept에 v1.0.823이 정책 없는 사용자의 `ListBuckets`를 `AccessDenied`로 거부한 결과 추가. 확인한 범위는 암묵적 Deny 하나다.

## 2026-11-25

* **Update**: 번들의 OKF 0.2 스펙 사본을 지우고 저장소 루트의 `templates/okf-spec-0.3.md`를 참조하도록 바꾸고, 번들 index의 okf_version을 0.3으로 변경.

## 2026-11-12

* **Creation**: [emulator는 Docker aarch64 이미지로, 실제 AWS 비교는 용도에 따라 두 리전으로 한다](decisions/2026-11-comparison-setup.md) 결정 기록. 비교 리전과 러너 생략 이유를 남긴다.
* **Creation**: [AWS Emulator는 오류 형식은 믿을 만하지만 권한과 판정은 release마다 다시 본다](topics/emulator-trust-boundary.md) 실측 기록. emulator 결과를 어디까지 믿을지 다음 작업이 판단하게 한다.
