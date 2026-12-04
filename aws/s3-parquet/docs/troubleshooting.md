# Troubleshooting

실습 중 실제로 겪은 문제와 해결 방법입니다.

## 업로드가 `SERVICE_UNAVAILABLE during UploadPart operation`으로 실패함

- 증상: 1,000만 행 CSV(약 1GiB)를 올리면 pyarrow가 `Service is unable to handle request`로 끝납니다. 컨테이너 메모리는 6GiB 중 1.6GiB만 쓰고 있었습니다.
- 원인: emulator v1.0.978의 S3는 저장한 객체와 미완료 part의 합이 1GiB에 가까워지면 거부합니다. 컨테이너 메모리를 늘려도 달라지지 않습니다.
- 해결: 이전 시나리오의 큰 객체를 지우거나, 컨테이너를 다시 띄우고 [3-bulk-write.md](3-bulk-write.md) 1단계부터 실행합니다. `aws s3 ls`에 보이지 않는 미완료 업로드도 자리를 차지하므로 `list-multipart-uploads`도 봅니다.

## `PutObject`가 `413 Content Too Large`로 실패함

- 원인: emulator가 요청 본문 16MiB 이상을 거부합니다. 15MiB까지는 성공했습니다.
- 해결: 멀티파트로 올립니다. pyarrow와 `aws s3 cp`는 큰 파일을 자동으로 나눕니다.

## `NotEmulatorError` 또는 `Your session has expired`

- 원인: 새 셸에서 `emulator.env`를 읽지 않아 실제 AWS 프로파일을 사용하려 했습니다. Python 코드는 `NotEmulatorError`로 멈추고, AWS CLI는 실제 계정으로 요청을 보냅니다.
- 해결: `lab/`에서 `source ../emulator.env`를 실행하고 `aws sts get-caller-identity`의 계정이 `000000000000`인지 봅니다.

## `list-parts`가 `NoSuchUpload`로 실패함

- 원인: 이전에 중단된 업로드가 여러 개 남아 있을 때 `Uploads[0]`을 쓰면 다른 key의 `UploadId`를 집습니다.
- 해결: `Uploads[?Key=='crash.parquet']`처럼 key로 거릅니다.

## 시작할 때 `Illegal SNI extension` 경고가 나옴

- 원인: pyarrow가 IP 주소를 TLS 호스트 이름으로 보냅니다. emulator가 경고만 남기고 요청은 처리합니다.
- 해결: 무시해도 됩니다.
