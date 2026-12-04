# S3와 Parquet 핸즈온: 왜 작아지고 빨라지며, 언제 쓰면 안 되는가

주문 이벤트 300만 건을 CSV와 Parquet으로 S3(AWS Emulator)에 저장하고, 용량과 쿼리 비용이 왜 달라지는지 단계별로 잽니다. 끝에서는 Parquet이 오히려 불리한 경우 7가지를 같은 방법으로 확인합니다. 실제 AWS 계정은 필요하지 않습니다.

## 문서

| 문서 | 내용 |
|---|---|
| [1-feature-map.md](docs/1-feature-map.md) | Parquet이 무엇인지, 기능 지도, 대안 비교, 읽는 순서 |
| [setup.md](docs/setup.md) | AWS Emulator 실행, 연결, 지연 주입, 정리 |
| [2-file-structure.md](docs/2-file-structure.md) | row group, column chunk, footer를 S3 Range GET으로 직접 읽기 |
| [3-bulk-write.md](docs/3-bulk-write.md) | 1,000만 행을 일정한 메모리로 쓰기, 멀티파트, 중단된 쓰기, 날짜 파티션 |
| [4-storage-size.md](docs/4-storage-size.md) | encoding과 압축을 하나씩 켜며 용량이 줄어드는 지점 찾기 |
| [5-query-speed.md](docs/5-query-speed.md) | column projection과 row group pruning을 GET 수와 바이트로 재기 |
| [6-when-not-parquet.md](docs/6-when-not-parquet.md) | 작은 데이터, 작은 파일, 한 건 조회와 수정, append, 압축된 데이터, 넓은 테이블 |
| [troubleshooting.md](docs/troubleshooting.md) | 실습 중 겪은 문제와 해결 |

## 실습 코드

| 경로 | 내용 |
|---|---|
| [compose.yaml](compose.yaml) | AWS Emulator와 30ms 지연 주입 컨테이너 |
| [emulator.env](emulator.env) | CLI와 SDK를 emulator로 보내는 환경 변수 |
| [lab/events.py](lab/events.py) | 같은 seed로 만드는 주문 이벤트 |
| [lab/common.py](lab/common.py) | S3 연결, 쿼리별 GET 수와 전송량 측정, 실제 AWS 호출 차단 |
| [lab/write_s3.py](lab/write_s3.py), [lab/partition.py](lab/partition.py) | 대용량 쓰기와 파티션 변환 |
| [lab/inspect_footer.py](lab/inspect_footer.py), [lab/storage.py](lab/storage.py), [lab/query.py](lab/query.py) | 구조, 용량, 쿼리 실험 |
| [lab/bad_cases.py](lab/bad_cases.py) | Parquet이 불리한 경우 |
| [imgs/haru/](imgs/haru/) | 다이어그램 spec과 프롬프트 |
