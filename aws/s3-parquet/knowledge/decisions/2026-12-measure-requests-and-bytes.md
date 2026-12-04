---
type: Decision
title: 비교 기준은 시간보다 GET 수와 전송 바이트로 잡는다
description: emulator에는 S3 지연이 없어 시간만 재면 작은 파일 문제가 가려지므로 요청 수와 바이트를 기준으로 하고 지연은 따로 주입한다
tags: [parquet, s3, duckdb, measurement]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-01T15:00:00Z }
---

## 결정

- 쿼리 비교는 DuckDB `EXPLAIN ANALYZE`의 GET 수와 수신 바이트를 먼저 보고, 시간은 보조로 쓴다.
- 작은 파일 실험만 `tc netem` 30ms 컨테이너로 다시 잰다.
- 실행마다 새 연결을 열고 `enable_external_file_cache=false`로 둔다.
- Python 코드는 endpoint가 `127.0.0.1`이 아니면 import 단계에서 멈춘다.

## 이유

지연이 없으면 파일 1,500개(GET 3,003번)와 1개(13번)의 시간이 0.48초와 0.15초라 문제가 작아 보인다. 30ms를 넣으면 4.04초와 1.18초가 된다. DuckDB가 병렬로 요청하므로 시간 비율은 요청 비율(231배)과 다르다.

emulator.env를 빠뜨린 셸에서 실행했을 때 실제 AWS 프로파일로 쓰기 요청을 만들려 했다. 자격 증명이 만료돼 나가지 않았을 뿐이라 코드에서 막는다.
