# 3. 카운터 테이블은 읽기 비용을 상수로 만들고 쓰기 경합을 더한다

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | trigger가 갱신하는 카운터 테이블로 글 수를 읽어 호출당 비용을 매칭 행 수와 분리 |
| 쓰는 도구 | `board_post_counts` 테이블과 `trg_sync_board_post_count` trigger, `loadtest/step_load.py`, `pgbench` |
| 입력 | 시나리오 2와 같은 10~80 RPS 부하. INSERT는 pgbench client 16개로 15초 |
| 작업 | 1. 카운터 테이블 API에 같은 부하 실행, 2. trigger 유무별 INSERT TPS 비교, 3. INSERT 중 wait event 확인, 4. trigger를 끈 사이 생긴 오차 확인과 보정 |
| 달성할 것 | 읽기 쪽 DB CPU가 호출 수와 거의 무관해지고, 그 대가로 INSERT TPS가 줄며 같은 카운터 행에서 lock 대기가 생긴다는 근거를 수치로 확보 |

## 카운터 테이블은 COUNT 결과를 쓰기 시점에 미리 계산해 둔다

[시나리오 2](./2-load-grows-with-calls.md)에서 COUNT API의 문제는 쿼리가 느린 것이 아니라 호출 한 번이 인덱스 항목 50만 개를 센다는 점이었습니다. 카운터 테이블은 세는 시점을 읽기에서 쓰기로 옮깁니다. 글이 하나 추가될 때마다 `board_post_counts`의 해당 게시판 행을 1 올리고, 글 수가 필요할 때는 그 행 하나만 읽습니다. 읽기 비용은 게시판에 글이 50만 개든 5,000만 개든 buffer 1개로 같습니다.

이 실습은 [`db/init.sql`](../db/init.sql)의 `AFTER INSERT OR DELETE` trigger로 카운터를 갱신합니다. trigger는 INSERT와 같은 트랜잭션 안에서 실행되므로, INSERT가 rollback되면 카운터 증가도 함께 rollback되어 카운터 값은 커밋된 행 수와 항상 같습니다.

카운터 테이블이 해결하지 않는 것도 있습니다.

- 조건이 바뀌는 COUNT. `board_id`별 카운터는 "board 1에서 오늘 쓴 글 수"나 "작성자 A의 글 수"에 답하지 못합니다. 조건 조합마다 카운터를 따로 만들어야 합니다.
- trigger를 거치지 않는 쓰기. `TRUNCATE`, trigger를 끈 상태의 대량 적재, 다른 테이블로 옮기는 작업은 카운터를 갱신하지 않습니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| 카운터 테이블 | 집계 결과를 행으로 저장해 두고 쓰기 때마다 갱신하는 테이블 | `board_post_counts(board_id, post_count)` |
| row-level trigger | 행 하나가 바뀔 때마다 실행되는 함수 | `trg_sync_board_post_count`가 `sync_board_post_count()` 호출 |
| hot row | 많은 트랜잭션이 동시에 UPDATE하려는 한 행 | `board_post_counts`의 게시판 4개 행 |
| `Lock:transactionid` | 다른 트랜잭션이 잡은 행 lock이 풀리기를, 즉 그 트랜잭션이 끝나기를 기다리는 wait event | 같은 게시판에 INSERT하는 pgbench client끼리 대기 |
| 보정(reconcile) | 카운터를 실제 COUNT 결과로 다시 맞추는 작업 | `UPDATE board_post_counts ... FROM (SELECT board_id, count(*) ...)` |

## COUNT를 줄이는 방식 비교

COUNT 비용을 줄이는 방식은 카운터 테이블 말고도 여럿이고, 정확도와 쓰기 비용 중 무엇을 내주는지가 다릅니다. 카운터 테이블은 정확한 값이 필요하고 쓰기가 읽기보다 훨씬 적을 때 맞는 선택입니다. 이 실습에서 측정한 것은 COUNT와 카운터 테이블(trigger) 두 가지이고, 나머지는 측정하지 않았습니다.

| 방식 | 읽기 한 번의 비용 | 정확도 | 쓰기 비용 | 맞는 상황 |
| --- | --- | --- | --- | --- |
| 매번 `count(*)` | 매칭 행 수에 비례 | 정확 | 없음 | 매칭 행이 적거나 호출이 드묾 |
| COUNT 결과 캐시(Redis, API 메모리, TTL) | cache hit면 상수. TTL마다 COUNT 1번 | TTL만큼 늦음 | 없음 | 몇 초에서 몇 분 늦은 값을 허용 |
| 카운터 테이블(trigger) | 상수(buffer 1개) | 커밋 기준 정확 | 쓰기마다 카운터 행 UPDATE. 같은 행에 대한 동시 쓰기는 직렬화 | 정확한 값 필요, 쓰기가 적음 |
| 카운터 테이블(API가 같은 트랜잭션에서 갱신) | 상수 | 모든 쓰기 경로가 갱신할 때만 정확 | trigger와 같음 | trigger를 쓰기 어려운 환경 |
| 통계 추정값(`pg_class.reltuples`, `EXPLAIN`의 `rows`) | 상수 | `ANALYZE` 시점의 추정 | 없음 | "약 50만 건"처럼 대략적인 표시 |
| 상한 COUNT(`SELECT count(*) FROM (SELECT 1 ... LIMIT 1001) t`) | 상한까지만 비례 | 상한 이하만 정확 | 없음 | "1,000+"처럼 상한을 넘으면 정확한 값이 필요 없음 |

캐시는 TTL이 끝나는 순간 동시에 들어온 요청이 모두 COUNT를 실행하는 cache stampede를 함께 고려해야 합니다. 시나리오 2의 처리 한계를 기준으로 하면, TTL이 끝난 순간 51개 넘는 요청이 동시에 cache miss를 내면 그 순간에는 캐시가 없는 것과 같은 포화가 생깁니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| `board_post_counts` | 게시판별 글 수 4행. 시드 때 `count(*) ... GROUP BY board_id`로 초기화 |
| `sync_board_post_count()` | INSERT면 +1, DELETE면 -1로 해당 게시판 행을 UPDATE |
| `/boards/{id}/posts/count-from-counter` | 카운터 테이블에서 한 행을 읽는 API |
| `db/insert_post.sql` | pgbench가 반복 실행하는 INSERT. 게시판 1~4 중 하나를 무작위로 고름 |

## 흐름

INSERT 트랜잭션 두 개가 같은 게시판에 동시에 글을 쓸 때 카운터 행에서 직렬화되는 흐름입니다.

```mermaid
sequenceDiagram
  participant T1 as 트랜잭션 1
  participant T2 as 트랜잭션 2
  participant P as posts
  participant C as board_post_counts (board 1)
  T1->>P: INSERT (board 1)
  T1->>C: trigger: UPDATE post_count + 1 (행 lock 획득)
  T2->>P: INSERT (board 1)
  T2->>C: trigger: UPDATE post_count + 1
  Note over T2,C: Lock:transactionid 대기
  T1->>T1: COMMIT (WAL flush 후 lock 해제)
  C-->>T2: lock 획득, 최신 값에 + 1
  T2->>T2: COMMIT
```

## 실습

[실습 환경 준비](./setup.md)의 상태에서 workspace 루트에서 실행합니다. 2단계부터는 `posts`에 행을 추가하므로 시나리오 2를 다시 측정하려면 데이터를 새로 만듭니다.

### 1. 카운터 테이블 API에 시나리오 2와 같은 부하 실행

시나리오 2와 같은 단계로 `--endpoint counter`만 바꿔 실행합니다.

```bash
uv run loadtest/step_load.py --endpoint counter --steps 10,20,40,60,80 --duration 30 --out results/counter.csv
```

원본은 [`results/counter.csv`](../results/counter.csv)입니다. 시나리오 2의 COUNT 결과를 오른쪽에 함께 놓았습니다.

| 목표 RPS | p50 | p99 | probe p50 | DB CPU | API CPU | DB 평균 실행 | buffer/호출 | COUNT일 때 DB CPU | COUNT일 때 p50 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 4ms | 8ms | 4ms | 4% | 5% | 0.021ms | 1 | 24% | 22ms |
| 20 | 4ms | 8ms | 4ms | 5% | 6% | 0.023ms | 1 | 42% | 22ms |
| 40 | 4ms | 6ms | 4ms | 6% | 13% | 0.021ms | 1 | 73% | 20ms |
| 60 | 3ms | 7ms | 4ms | 5% | 13% | 0.018ms | 1 | 94% | 2,004ms |
| 80 | 3ms | 6ms | 3ms | 4% | 12% | 0.015ms | 1 | 101% | 4,363ms |

카운터 테이블 API는 호출당 buffer 1개, 평균 0.02ms만 썼고, DB CPU는 RPS와 관계없이 4~6%에 머물렀습니다. 이 4~6%는 대부분 쿼리 실행이 아니라 연결 처리와 `docker stats`, `psql` 측정 자체의 비용입니다. 호출당 비용이 0.02ms이면 1코어의 처리 한계는 계산상 수만 RPS라서, 이 실습의 부하 범위에서는 DB가 포화하지 않고 pool 대기도 생기지 않습니다. PK 조회 API의 p50도 80 RPS까지 3~4ms를 유지했습니다.

API CPU는 5%에서 13% 사이로, 시나리오 2의 COUNT API(7%~15%)와 비슷한 크기로 RPS를 따라 올랐습니다. API CPU는 쿼리 비용이 아니라 HTTP 요청 수에 비례한다는 뜻이고, 이 값을 줄이려면 API 호출 수 자체를 줄여야 합니다. `docker stats` 표본이 단계당 10개 안팎이라 같은 RPS에서도 몇 %p씩 흔들립니다.

### 2. trigger 유무별 INSERT TPS 비교

카운터를 갱신하는 비용은 쓰기 쪽에 생깁니다. pgbench client 16개로 15초 동안 INSERT를 반복해 trigger가 켜진 상태의 TPS를 재고, trigger를 끈 상태에서 다시 잽니다. pgbench는 postgres 컨테이너 안에 있으므로 INSERT 스크립트를 컨테이너로 복사해 실행합니다.

```bash
docker compose cp db/insert_post.sql postgres:/tmp/insert_post.sql
docker compose exec -T postgres pgbench -U app -n -c 16 -j 2 -T 15 -f /tmp/insert_post.sql board | grep -E "latency average|tps"
docker compose exec -T postgres psql -U app -d board -c "ALTER TABLE posts DISABLE TRIGGER trg_sync_board_post_count;"
docker compose exec -T postgres pgbench -U app -n -c 16 -j 2 -T 15 -f /tmp/insert_post.sql board | grep -E "latency average|tps"
docker compose exec -T postgres psql -U app -d board -c "ALTER TABLE posts ENABLE TRIGGER trg_sync_board_post_count;"
```

- `-n`: pgbench 기본 테이블이 없으므로 시작 전 VACUUM을 건너뜁니다.
- `-c 16 -j 2`: client 16개를 thread 2개로 나눠 실행합니다. 게시판이 4개라 같은 카운터 행을 노리는 client가 평균 4개입니다.
- `board`: 접속할 DB 이름은 마지막 위치 인자로 줍니다. psql과 달리 pgbench의 `-d`는 `--debug`라서, `-d board`로 쓰면 요청마다 debug 로그를 출력하느라 TPS가 낮게 측정됩니다.

위가 trigger를 켠 상태, 아래가 끈 상태입니다. TPS는 실행마다 몇 % 달라집니다.

```text
latency average = 5.487 ms
tps = 2916.106506 (without initial connection time)
ALTER TABLE
latency average = 1.856 ms
tps = 8621.805969 (without initial connection time)
ALTER TABLE
```

trigger를 켜면 INSERT TPS가 8,622에서 2,916으로 약 1/3이 되고, INSERT 한 건의 평균 latency는 1.9ms에서 5.5ms로 늘었습니다. trigger가 하는 일은 한 행 UPDATE 하나뿐인데 처리량이 3배 차이 나는 이유는 다음 단계에서 확인합니다.

### 3. INSERT 중 카운터 행 lock 대기 확인

TPS 차이가 trigger의 UPDATE 실행 비용 때문인지, 같은 카운터 행을 기다리는 시간 때문인지 구분하려면 INSERT 중인 backend가 무엇을 기다리는지 봐야 합니다. pgbench를 12초 동안 background로 돌리면서 `pg_stat_activity`의 wait event를 0.5초 간격으로 10번 모읍니다. `wait_event`가 비어 있으면 CPU에서 실행 중인 상태입니다.

```bash
docker compose exec -T postgres pgbench -U app -n -c 16 -j 2 -T 12 -f /tmp/insert_post.sql board > /dev/null 2>&1 &
sleep 3
for i in $(seq 1 10); do
  docker compose exec -T postgres psql -U app -d board -At -c \
    "SELECT coalesce(wait_event_type || ':' || wait_event, 'CPU') FROM pg_stat_activity WHERE application_name = 'pgbench' AND state = 'active'"
  sleep 0.5
done | sort | uniq -c | sort -rn
wait
```

표본 139개를 wait event별로 센 결과입니다. 표본 수는 실행마다 달라집니다.

```text
     71 Lock:transactionid
     21 Lock:tuple
     19 LWLock:WALWrite
      9 CPU
      7 LWLock:LockManager
      7 IO:WALSync
      3 Client:ClientRead
      1 LWLock:BufferContent
      1 IO:WALWrite
```

표본의 66%(`71 + 21`)가 행 lock 대기입니다. `Lock:transactionid`는 같은 카운터 행을 먼저 UPDATE한 트랜잭션이 COMMIT하기를 기다리는 상태이고, `Lock:tuple`은 그 행을 기다리는 줄에서 순서를 기다리는 상태입니다. CPU에서 실행 중인 표본은 9개뿐이므로, TPS를 낮춘 원인은 UPDATE 실행 비용이 아니라 같은 게시판에 쓰는 트랜잭션끼리 카운터 행 하나를 차례로 잡아야 하는 직렬화입니다. 앞 트랜잭션은 WAL을 flush하고 COMMIT해야 lock을 놓으므로(`LWLock:WALWrite`, `IO:WALSync`), 게시판 하나에 대한 INSERT 처리량의 상한은 COMMIT 한 번에 걸리는 시간으로 정해집니다.

### 4. trigger를 끈 사이 생긴 오차 확인과 보정

2단계에서 trigger를 끄고 INSERT한 행은 카운터에 반영되지 않았습니다. 카운터 합계와 실제 행 수를 비교합니다.

```bash
docker compose exec -T postgres psql -U app -d board -c \
  "SELECT (SELECT sum(post_count) FROM board_post_counts) AS counter_sum, (SELECT count(*) FROM posts) AS real_count;"
```

```text
 counter_sum | real_count
-------------+------------
     2078730 |    2208098
```

두 값의 차이 129,368은 trigger를 끈 15초 동안 넣은 행 수(`8,622 TPS × 15초 ≈ 129,000`)와 같습니다. trigger를 다시 켜도 카운터는 끈 동안의 INSERT를 따라잡지 않습니다.

카운터를 실제 COUNT로 다시 맞춥니다. 보정 중에 INSERT가 들어오면 COUNT를 읽은 시점과 카운터를 쓴 시점 사이의 INSERT가 빠지거나 두 번 반영될 수 있으므로, 같은 트랜잭션에서 `posts`에 `SHARE` lock을 잡아 보정이 끝날 때까지 쓰기를 멈춥니다. 보정은 시나리오 1의 COUNT를 게시판 수만큼 실행하는 작업이라, 쓰기가 적은 시간에 실행합니다.

```bash
docker compose exec -T postgres psql -U app -d board <<'SQL'
BEGIN;
LOCK TABLE posts IN SHARE MODE;
UPDATE board_post_counts c
SET post_count = s.cnt
FROM (SELECT board_id, count(*) AS cnt FROM posts GROUP BY board_id) s
WHERE c.board_id = s.board_id;
COMMIT;
SELECT (SELECT sum(post_count) FROM board_post_counts) AS counter_sum, (SELECT count(*) FROM posts) AS real_count;
SQL
```

```text
BEGIN
LOCK TABLE
UPDATE 4
COMMIT
 counter_sum | real_count
-------------+------------
     2208098 |    2208098
```

카운터 합계가 실제 행 수와 다시 같아졌습니다. 이 실습을 끝낸 뒤 다른 시나리오를 다시 측정하려면 [실습 환경 준비](./setup.md#데이터를-처음-상태로-되돌리는-시점)에 따라 데이터를 새로 만듭니다.

## 부록. 실무에서 얻는 것

카운터 테이블은 COUNT의 비용을 없애지 않고 읽기에서 쓰기로 옮깁니다. 읽기가 쓰기보다 훨씬 많은 게시판 글 수 같은 값이면 이 이동이 이득이지만, 쓰기가 몰리는 값(조회수, 좋아요 수)이면 hot row lock 대기가 INSERT 처리량의 상한이 됩니다. 이때는 카운터 행을 게시판마다 여러 개(`board_id`, `slot`)로 나눠 쓰고 읽을 때 합치거나, 변경분을 별도 테이블에 쌓고 주기적으로 합치는 방식으로 같은 행에 대한 동시 UPDATE를 줄입니다. 두 방식은 이 실습에서 측정하지 않았습니다.

카운터는 쓰기 경로가 모두 trigger나 같은 갱신 코드를 거친다는 전제 위에서만 정확합니다. 대량 적재를 빠르게 하려고 trigger를 끄는 운영 작업 하나로 카운터가 틀어지고, 틀어진 카운터는 스스로 돌아오지 않습니다. 카운터를 도입할 때는 보정 쿼리와 실행 주기, 그리고 카운터와 실제 값의 차이를 감시하는 방법을 함께 정해 둡니다.

## 참고 문서

1. [PostgreSQL 16 문서: Overview of Trigger Behavior](https://www.postgresql.org/docs/16/trigger-definition.html)
2. [PostgreSQL 16 문서: Explicit Locking](https://www.postgresql.org/docs/16/explicit-locking.html)
3. [PostgreSQL 16 문서: Wait Events (pg_stat_activity)](https://www.postgresql.org/docs/16/monitoring-stats.html#WAIT-EVENT-TABLE)
4. [PostgreSQL 16 문서: pgbench](https://www.postgresql.org/docs/16/pgbench.html)
5. [PostgreSQL Wiki: Count estimate](https://wiki.postgresql.org/wiki/Count_estimate)
