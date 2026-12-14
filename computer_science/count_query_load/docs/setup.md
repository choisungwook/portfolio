# 실습 환경 준비

PostgreSQL 16.16과 FastAPI API를 docker compose로 띄웁니다. 시나리오 문서의 명령은 모두 이 workspace 루트(`computer_science/count_query_load`)에서 실행합니다.

## 준비물

| 항목 | 용도 |
| --- | --- |
| Docker와 docker compose v2 | PostgreSQL, API 컨테이너 실행 |
| [uv](https://docs.astral.sh/uv/) | 부하 스크립트 `loadtest/step_load.py` 실행. 의존성은 스크립트 머리의 PEP 723 블록이 고정합니다 |
| CPU 3코어 이상 | DB와 API에 각각 1코어를 주고, 부하 스크립트와 `docker stats`가 나머지를 씁니다 |

## 구성

`compose.yaml`은 두 컨테이너에 CPU를 1코어씩만 줍니다(`cpus: 1.0`). 호스트 코어 수와 상관없이 같은 지점에서 포화가 일어나야 독자의 수치가 문서와 비슷하게 나오기 때문입니다.

| 서비스 | 호스트 포트 | 설정 |
| --- | --- | --- |
| `postgres` | `15432` | `pg_stat_statements` 활성화, `max_parallel_workers_per_gather=0`, 메모리 1GB |
| `api` | `18000` | uvicorn worker 1개, asyncpg pool 크기 `DB_POOL_SIZE`(기본 10), 메모리 512MB |

`max_parallel_workers_per_gather=0`으로 parallel query를 끈 이유는 [knowledge 결정 기록](../knowledge/decisions/2026-12-measurement-setup.md)에 있습니다.

## 기동

저장소 루트에서 workspace로 이동한 뒤 이미지를 빌드하고, 두 컨테이너의 healthcheck가 통과할 때까지 기다립니다.

```bash
cd computer_science/count_query_load
docker compose up -d --build --wait
```

PostgreSQL이 처음 뜰 때 `db/init.sql`이 `posts` 테이블에 200만 행(게시판 4개에 50만 행씩)을 넣고 인덱스, 카운터 테이블, trigger를 만든 뒤 `VACUUM ANALYZE`까지 실행합니다. 4코어 장비에서 약 7초 걸렸습니다.

## 동작 확인

COUNT API와 카운터 테이블 API가 같은 값을 돌려주는지 확인합니다.

```bash
curl -s localhost:18000/boards/1/posts/count; echo
curl -s localhost:18000/boards/1/posts/count-from-counter; echo
```

```text
{"board_id":1,"count":500000}
{"board_id":1,"count":500000}
```

## 정리

컨테이너와 데이터 볼륨을 함께 지웁니다. 다음 `up`에서 `db/init.sql`이 다시 실행되어 처음 상태로 돌아갑니다.

```bash
docker compose down -v
```

## 데이터를 처음 상태로 되돌리는 시점

시나리오 1의 UPDATE 실험과 시나리오 3의 INSERT 실험은 `posts` 테이블과 인덱스를 바꿉니다. 바뀐 상태에서 시나리오 2의 부하를 걸면 호출당 읽는 buffer 수가 달라져 문서 수치와 비교할 수 없습니다. 시나리오를 다시 시작할 때는 `docker compose down -v`와 `docker compose up -d --build --wait`로 데이터를 새로 만듭니다.
