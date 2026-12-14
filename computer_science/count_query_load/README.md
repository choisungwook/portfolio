# COUNT 쿼리 호출 수와 DB·API 부하 핸즈온

인덱스를 타는 `SELECT count(*) ... WHERE board_id = $1` API를 호출 수만 늘려 가며, PostgreSQL CPU가 호출 수에 비례해 오르다가 포화한 뒤 API의 pool 대기와 무관한 API의 latency까지 나빠지는 과정을 docker compose로 재현합니다. 마지막에는 카운터 테이블로 호출당 비용을 상수로 바꾸고 그 대가로 늘어나는 쓰기 비용을 잽니다.

## 문서

| 번호 | 문서 |
| --- | --- |
| 0 | [실습 환경 준비](./docs/setup.md) |
| 1 | [인덱스를 타는 COUNT도 호출마다 매칭된 인덱스 항목을 전부 읽는다](./docs/1-count-cost-per-call.md) |
| 2 | [호출 수에 비례하던 DB CPU가 포화하면 대기가 API 전체로 번진다](./docs/2-load-grows-with-calls.md) |
| 3 | [카운터 테이블은 읽기 비용을 상수로 만들고 쓰기 경합을 더한다](./docs/3-counter-table.md) |
| - | [트러블슈팅](./docs/troubleshooting.md) |

## 디렉터리

| 경로 | 내용 |
| --- | --- |
| `compose.yaml` | PostgreSQL 16.16과 API, 각 1코어 제한 |
| `db/init.sql` | 200만 행 시드, 인덱스, 카운터 테이블과 trigger |
| `db/insert_post.sql` | 시나리오 3의 pgbench INSERT 스크립트 |
| `api/` | FastAPI + asyncpg API. COUNT, 카운터 테이블, PK 조회 endpoint |
| `loadtest/step_load.py` | RPS 단계별 부하와 측정 |
| `loadtest/plot_results.py` | `results/` CSV로 비교 그래프 생성 |
| `results/` | 문서에 쓴 측정 원본 CSV |
