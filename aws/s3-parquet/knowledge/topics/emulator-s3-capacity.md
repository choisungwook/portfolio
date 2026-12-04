---
type: Topic
title: emulator S3는 1GiB 근처에서 업로드를 거부한다
description: AWS Emulator v1.0.978의 S3 저장 총량과 요청 본문 한도 실측
tags: [aws-emulator, s3]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-01T15:00:00Z }
---

emulator v1.0.978에서 저장한 객체와 미완료 part의 합이 1,015MiB까지 올라갔고 그다음 `UploadPart`가 `SERVICE_UNAVAILABLE`로 실패했다. 컨테이너 메모리는 6GiB 중 1.6GiB였다. `PutObject`는 15MiB까지 되고 16MiB부터 413이다. `--help`에는 조절 옵션이 없고, User Guide의 확인한 페이지에도 수치가 없다.

- 실습 데이터를 300만 행으로 둔 이유다. CSV, CSV.gz, Parquet, 섞은 Parquet을 합쳐 약 650MiB다.
- 강제 종료 실험의 미완료 part(약 110MiB)도 총량에 들어가므로 [시나리오 6](../../docs/6-when-not-parquet.md)은 작은 파일 실험 전에 큰 객체를 지운다.
- 객체를 지우면 자리가 다시 생긴다.
