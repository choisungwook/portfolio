# 트러블슈팅

실습 환경을 만들고 측정하면서 겪은 문제를 증상과 해결 방법으로 남깁니다.

## postgres가 healthy인데 API가 `ConnectionRefusedError`로 시작하지 못함

`docker compose up` 직후 `api` 컨테이너가 `Connect call failed ('172.18.0.2', 5432)`를 남기고 종료됩니다.

postgres 이미지의 entrypoint는 `docker-entrypoint-initdb.d`의 SQL을 실행하는 동안 unix socket만 listen하는 임시 서버를 띄웁니다. healthcheck를 `pg_isready -U app -d board`로 쓰면 이 임시 서버에 socket으로 붙어 성공하므로, 200만 행을 넣는 도중에 `service_healthy`가 되고 API가 TCP로 접속하다 거부됩니다. healthcheck에 `-h 127.0.0.1`을 붙여 TCP로 검사하면 init이 끝나고 본 서버가 TCP를 열 때까지 healthy가 되지 않습니다.

## 부하 스크립트가 단계 사이에서 `RemoteProtocolError: Server disconnected`로 종료됨

과부하 단계가 끝난 뒤 `/stats`를 읽는 요청이 이 오류로 실패했습니다. 부하용 `httpx.AsyncClient`의 keep-alive 연결 중 uvicorn이 이미 닫은 연결을 재사용했기 때문입니다(uvicorn 기본 `--timeout-keep-alive`는 5초). `/stats`와 `/stats/reset`은 매번 새 client로 호출하도록 [`call_control_api`](../loadtest/step_load.py)를 분리했습니다.

## `docker compose up --wait` 직후 첫 요청이 `ReadError`로 실패함

`api`에 healthcheck가 없으면 `--wait`는 컨테이너가 running이 되는 순간 돌아오고, 그때 uvicorn은 아직 pool을 여는 중이라 요청을 받지 못합니다. `compose.yaml`의 `api`에 `/stats`를 호출하는 healthcheck를 추가했습니다.

## INSERT 실험 뒤 COUNT의 buffer 수가 425에서 1,685로 늘어남

pgbench로 16만 행을 넣은 상태에서 시나리오 2를 다시 돌리자 `buffers_per_call`이 1,685가 되었습니다. 새로 넣은 행이 있는 heap page는 아직 VACUUM이 visibility map에 all-visible로 표시하지 않아 Index Only Scan이 heap을 직접 읽었기 때문입니다([시나리오 1](./1-count-cost-per-call.md)의 heap fetch와 같은 현상). 수치를 비교하려면 `docker compose down -v`로 데이터를 새로 만듭니다.

## pgbench TPS가 낮고 터미널에 `pgbench: client 8 sending INSERT ...`가 쏟아짐

psql 습관대로 `pgbench -U app -d board ...`로 실행하면 이 증상이 생깁니다. pgbench의 `-d`는 DB 이름이 아니라 `--debug`라서, 요청마다 debug 로그를 stderr로 출력하느라 TPS가 낮게 측정됩니다. DB 이름은 마지막 위치 인자로 줍니다(`pgbench -U app -n ... -f /tmp/insert_post.sql board`).

## Docker Hub에서 이미지를 받지 못함(429 Too Many Requests)

익명 pull 한도를 넘으면 `postgres:16.16` pull이 429로 실패합니다. Docker Hub에 로그인하거나, 같은 공식 이미지를 미러하는 `mirror.gcr.io/library/postgres:16`을 받아 tag를 붙입니다.

```bash
docker pull mirror.gcr.io/library/postgres:16
docker tag mirror.gcr.io/library/postgres:16 postgres:16.16
```

`mirror.gcr.io/library/postgres:16`은 floating tag라 받는 시점에 따라 16.x의 다른 patch 버전일 수 있습니다. `docker run --rm postgres:16.16 postgres --version`으로 버전을 확인합니다.
