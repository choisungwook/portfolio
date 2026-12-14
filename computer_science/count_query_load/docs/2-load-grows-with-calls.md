# 2. 호출 수에 비례하던 DB CPU가 포화하면 대기가 API 전체로 번진다

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | 호출당 비용이 큰 COUNT API의 호출 수를 늘릴 때 DB와 API에 생기는 부하 |
| 쓰는 도구 | `loadtest/step_load.py`, `pg_stat_statements`, `docker stats`, API의 `/stats` |
| 입력 | COUNT API에 10, 20, 40, 60, 80 RPS를 30초씩. 같은 시간 동안 PK 조회 API에 5 RPS |
| 작업 | 1. 단계별 부하 실행, 2. 포화 전 구간 해석, 3. 포화 후 구간 해석, 4. pool 크기를 40으로 늘려 재측정 |
| 달성할 것 | DB CPU가 호출 수에 비례해 오르는 구간과, 처리 한계(약 51 RPS)를 넘은 뒤 pool 대기와 timeout이 COUNT와 무관한 API까지 번지는 구간을 수치로 구분 |

## 호출 수는 그대로 DB CPU 사용량이 된다

[시나리오 1](./1-count-cost-per-call.md)에서 COUNT 한 번은 인덱스 page 424개와 항목 50만 개를 읽었고(`pg_stat_statements`의 `buffers_per_call`은 EXPLAIN보다 1 많은 425로 기록되며, 세는 범위의 차이로 추정됩니다), `pg_stat_statements`로 잰 평균 실행 시간은 약 19.5ms였습니다. 이 시간은 디스크를 기다리는 시간이 아니라 shared buffers에 있는 page를 세는 CPU 시간이므로, DB가 1코어를 가졌다면 1초에 처리할 수 있는 COUNT는 `1000 / 19.5 ≈ 51`번입니다. 호출이 51 RPS보다 적으면 DB CPU 사용률은 `RPS × 19.5ms`로 호출 수에 비례하고, 51 RPS를 넘으면 처리하지 못한 요청이 어딘가에 쌓입니다.

요청이 쌓이는 곳은 DB가 아니라 API의 커넥션 pool입니다. API는 pool에 커넥션을 10개만 갖고 있으므로 DB에서 동시에 실행되는 COUNT는 최대 10개이고, 나머지 요청은 API 프로세스 안에서 커넥션이 반납되기를 기다립니다. PK 조회처럼 1ms 만에 끝나는 API도 같은 pool에서 커넥션을 빌리므로, COUNT 때문에 생긴 대기열 뒤에 줄을 서게 됩니다.

이 시나리오가 다루지 않는 것은 다음과 같습니다.

- API 프로세스 자체의 CPU 한계. 80 RPS 단계에서 API CPU는 15%였으므로(COUNT와 probe를 합쳐 85 RPS) 요청 한 건에 약 1.8ms의 CPU를 썼고, 1코어 기준 500 RPS 이상에서야 API가 먼저 포화합니다.
- 여러 API 인스턴스와 scale out. API를 늘려도 DB가 같으면 처리 한계는 그대로라는 점만 부록에서 다룹니다.

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| RPS | 초당 요청 수 | `--steps 10,20,40,60,80` |
| open model | 응답을 기다리지 않고 정해진 간격으로 요청을 보내는 부하 방식. 서버가 느려져도 요청 속도가 줄지 않음 | `constant_rate()`가 `1/rps`초 간격으로 요청 생성 |
| 처리 한계 | 자원 하나가 1초에 끝낼 수 있는 요청 수. `1초 / 요청당 자원 사용 시간` | DB 1코어 기준 `1000 / 19.5 ≈ 51` RPS |
| pool 대기 | API가 pool에서 커넥션을 빌리기까지 기다린 시간 | `pool_wait_p50_ms` |
| in-flight | API가 받았지만 아직 응답하지 않은 요청 수 | `peak_in_flight` |
| probe | 부하 대상과 다른 API에 낮은 RPS로 보내 영향을 재는 요청 | `/posts/{id}`에 5 RPS |

## 처리 한계를 넘는 순간을 알아야 하는 이유

포화 전에는 COUNT API의 latency가 22ms 안팎으로 거의 변하지 않습니다. API latency만 보는 모니터링으로는 DB CPU가 73%까지 오른 40 RPS와 24%인 10 RPS를 구별할 수 없고, 남은 여유가 얼마인지도 알 수 없습니다. 그러다 호출이 처리 한계를 넘으면 latency는 서서히 늘지 않고 ms에서 초 단위로 한 번에 뜁니다. 대기열은 `도착 속도 - 처리 속도`만큼 매초 쌓이기 때문입니다.

이 순간 피해는 COUNT API에 머물지 않습니다. 같은 pool을 쓰는 모든 API가 함께 느려지고, timeout으로 포기한 요청도 DB에서는 끝까지 실행되어 CPU를 씁니다. 장애 원인은 COUNT 한 개인데 증상은 서비스 전체의 latency로 나타나므로, 호출당 비용과 처리 한계를 미리 계산해 두지 않으면 원인을 찾는 데 시간이 걸립니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| `loadtest/step_load.py` | RPS 단계마다 대상 API와 probe API에 open model 부하를 걸고, latency, CPU, DB 통계를 한 행으로 기록 |
| `api` | FastAPI + asyncpg. pool 크기 `DB_POOL_SIZE`(기본 10). 요청마다 pool 대기 시간과 쿼리 시간을 [`fetch_one`](../api/app.py)에서 기록 |
| `/stats`, `/stats/reset` | API 프로세스 안의 endpoint별 통계 조회와 초기화([`stats.py`](../api/stats.py)) |
| `postgres` | 1코어 제한. `pg_stat_statements`가 쿼리별 호출 수, 평균 실행 시간, buffer 수 기록 |
| `docker stats` | 컨테이너별 CPU 사용률. 100%가 1코어 |

## 흐름

COUNT 요청이 처리 한계를 넘었을 때 어디에서 기다리는지 나타낸 흐름입니다.

```mermaid
flowchart LR
  C["COUNT 요청<br/>N RPS"] --> Q["API 프로세스의<br/>pool 대기열"]
  K["PK 조회 요청<br/>5 RPS"] --> Q
  T["10초 timeout으로<br/>클라이언트가 포기한 요청"] -. "대기열에 남아<br/>DB에서 그대로 실행" .-> Q
  Q --> P["asyncpg pool<br/>커넥션 10개"]
  P --> D["PostgreSQL 1코어<br/>COUNT 1번 = CPU 19.5ms<br/>처리 한계 약 51 RPS"]
```

## 실습

[실습 환경 준비](./setup.md)로 데이터를 새로 만든 상태에서 workspace 루트에서 실행합니다.

### 1. COUNT API에 단계별 부하 실행

`step_load.py`는 `--steps`의 RPS마다 다음 순서를 반복합니다.

1. API의 `/stats/reset`과 `pg_stat_statements_reset()`으로 이전 단계의 통계를 지웁니다.
2. 대상 API에 목표 RPS로, PK 조회 API `/posts/{id}`에 5 RPS로 `--duration`초 동안 요청을 보냅니다. 요청은 [`constant_rate()`](../loadtest/step_load.py#L54-L61)가 응답을 기다리지 않고 `1/rps`초 간격으로 만들고, 게시판 번호와 글 번호는 매번 무작위로 고릅니다.
3. 부하를 거는 동안 `docker stats`를 반복 실행해 두 컨테이너의 CPU 사용률을 모읍니다.
4. 보낸 요청이 모두 응답하거나 10초 timeout에 걸리면 API의 `/stats`와 `pg_stat_statements`를 읽어 한 행으로 출력합니다.

COUNT API(`--endpoint count`)에 5단계를 30초씩 겁니다. 약 5분 걸립니다.

```bash
uv run loadtest/step_load.py --endpoint count --steps 10,20,40,60,80 --duration 30 --out results/count.csv
```

출력의 각 열 의미는 다음과 같습니다.

| 열 | 뜻 |
| --- | --- |
| `ok_rps` | 성공 응답 수를 `--duration`으로 나눈 값. 부하가 끝난 뒤 대기열을 비우며 끝난 응답도 포함 |
| `errors` | 10초 안에 응답받지 못한 요청 수 |
| `p50_ms`, `p99_ms` | 성공한 COUNT 요청의 latency |
| `probe_p50_ms` | 같은 시간 PK 조회 API의 p50 latency |
| `db_cpu_pct`, `api_cpu_pct` | 컨테이너 CPU 사용률 평균 |
| `db_calls`, `db_mean_ms`, `buffers_per_call` | 통계를 읽은 시점까지 DB가 실행한 COUNT 수, 평균 실행 시간, 호출당 buffer 수 |
| `peak_in_flight`, `pool_wait_p50_ms` | API가 동시에 안고 있던 COUNT 요청의 최댓값, pool 대기 p50 |

5단계 결과를 표로 옮겼습니다. 원본은 [`results/count.csv`](../results/count.csv)이고, 포화 후 구간(60, 80 RPS)의 수치는 실행마다 크게 달라집니다. 같은 조건의 다른 실행에서 60 RPS의 p50은 3,251ms였습니다.

| 목표 RPS | p50 | p99 | probe p50 | DB CPU | API CPU | DB 평균 실행 | peak in-flight | pool 대기 p50 | errors |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 22ms | 37ms | 5ms | 24% | 7% | 19.6ms | 1 | 0ms | 0 |
| 20 | 22ms | 37ms | 5ms | 42% | 7% | 19.7ms | 1 | 0ms | 0 |
| 40 | 20ms | 47ms | 4ms | 73% | 9% | 18.0ms | 3 | 0ms | 0 |
| 60 | 2,004ms | 2,680ms | 1,896ms | 94% | 11% | 152.1ms | 154 | 1,843ms | 0 |
| 80 | 4,363ms | 9,843ms | 4,116ms | 101% | 15% | 165.4ms | 763 | 5,596ms | 720 |

![COUNT와 카운터 테이블의 DB CPU와 latency 비교](../imgs/count-vs-counter.png)

### 2. 포화 전 구간: DB CPU만 호출 수에 비례해 오름

10, 20, 40 RPS에서 DB CPU는 24%, 42%, 73%로 RPS와 거의 비례했습니다. 계산값 `RPS × 19.5ms`는 각각 20%, 39%, 78%이고, 측정값과의 차이는 `docker stats` 표본 오차와 연결 처리 같은 COUNT 밖의 CPU입니다. `buffers_per_call`은 모든 단계에서 425로 같았습니다. 호출 한 번의 비용은 변하지 않았고, 호출 수만큼 곱해졌다는 뜻입니다.

같은 구간에서 COUNT API의 p50은 20~22ms로 변하지 않았습니다. pool 대기도 0ms이고 peak in-flight도 3 이하라, API 쪽에서 보면 40 RPS는 10 RPS와 같은 상태입니다. 측정한 DB CPU 기준으로 여유가 27%밖에 남지 않았다는 신호는 API latency에 나타나지 않습니다.

API CPU는 7%에서 15%까지 RPS를 따라 올랐지만, COUNT가 아닌 HTTP 처리 비용입니다. [시나리오 3](./3-counter-table.md)의 카운터 테이블 API도 같은 RPS에서 비슷한 API CPU를 썼습니다.

### 3. 포화 후 구간: 대기열이 API에 쌓이고 PK 조회까지 느려짐

60 RPS는 처리 한계 51 RPS를 넘습니다. DB CPU가 94%까지 올랐고, 초과분이 API의 pool 대기열에 쌓이면서 pool 대기 p50이 0ms에서 1,843ms로 늘었습니다. COUNT API의 p50 2,004ms 중 대부분이 쿼리 실행이 아니라 이 대기 시간입니다.

DB 평균 실행 시간도 19.5ms에서 152ms로 늘었습니다. 쿼리가 바뀐 것이 아니라 pool 커넥션 10개가 동시에 COUNT를 실행하며 1코어를 나눠 썼기 때문입니다. 동시 실행 수 10을 처리량 51 RPS로 나누면 약 196ms로, 측정값과 같은 크기입니다(Little's Law: 동시 실행 수 = 처리량 × 실행 시간).

PK 조회 API의 p50은 5ms에서 1,896ms로 늘었습니다. 이 API의 쿼리는 1ms 남짓이지만 COUNT와 같은 pool 대기열 뒤에 섰기 때문에, COUNT를 전혀 호출하지 않는 사용자도 2초를 기다렸습니다.

80 RPS에서는 대기열이 30초 동안 계속 쌓여 peak in-flight가 763이 되었고, 대기가 10초를 넘은 720개 요청이 timeout으로 실패했습니다. 그런데 DB는 그 시점까지 COUNT를 2,196번 실행했습니다. 성공 응답은 `56.0 × 30 = 1,680`건이므로 적어도 516번은 클라이언트가 이미 포기한 요청을 위해 실행한 COUNT입니다. 이 실습의 FastAPI와 uvicorn은 클라이언트가 연결을 끊어도 실행 중인 handler를 취소하지 않았고(`db_calls`가 성공 수보다 많음), timeout은 클라이언트를 보호할 뿐 서버 부하를 줄이지 않습니다.

### 4. pool 크기를 40으로 늘려 같은 부하 재측정

pool 대기가 문제처럼 보이므로 pool을 40으로 늘리면 나아지는지 확인합니다. `DB_POOL_SIZE`를 바꿔 API만 다시 만든 뒤 40, 60 RPS를 겁니다.

```bash
DB_POOL_SIZE=40 docker compose up -d --wait api
uv run loadtest/step_load.py --endpoint count --steps 40,60 --duration 30 --out results/count-pool40.csv
```

원본은 [`results/count-pool40.csv`](../results/count-pool40.csv)입니다. 1단계의 pool 10 결과와 나란히 놓았습니다.

| 목표 RPS | pool | p50 | p99 | probe p50 | DB CPU | DB 평균 실행 | peak in-flight | pool 대기 p50 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 40 | 10 | 20ms | 47ms | 4ms | 73% | 18.0ms | 3 | 0ms |
| 40 | 40 | 20ms | 63ms | 4ms | 75% | 18.7ms | 3 | 0ms |
| 60 | 10 | 2,004ms | 2,680ms | 1,896ms | 94% | 152.1ms | 154 | 1,843ms |
| 60 | 40 | 2,069ms | 4,311ms | 1,419ms | 99% | 619.1ms | 195 | 1,407ms |

40 RPS에서는 pool 크기와 관계없이 결과가 같았습니다. 처리 한계 아래에서는 동시에 실행되는 COUNT가 3개 이하라 커넥션 10개도 다 쓰지 않았기 때문입니다.

60 RPS에서 pool을 40으로 늘리자 pool 대기 p50은 1,843ms에서 1,407ms로 줄었지만, DB 평균 실행 시간이 152ms에서 619ms로 4배 늘었습니다. 1코어에서 동시에 실행되는 COUNT가 10개에서 40개로 늘어 각 쿼리가 CPU를 1/40씩 나눠 썼기 때문이고, Little's Law로 계산한 `40 / 51 RPS ≈ 784ms`와 같은 방향입니다. 대기가 API의 pool에서 DB의 CPU 대기열로 옮겨 갔을 뿐 처리 한계는 51 RPS 그대로이므로 COUNT API의 p50은 2,004ms에서 2,069ms로 거의 같았고, p99는 2,680ms에서 4,311ms로 나빠졌습니다. PK 조회 API는 커넥션을 더 빨리 얻어 p50이 1,896ms에서 1,419ms로 줄었지만, 1ms짜리 쿼리가 COUNT 40개와 CPU를 나눠 쓰므로 여전히 초 단위입니다. DB 쪽에서 보면 backend 40개가 1코어를 나눠 쓰는 상태라 커넥션마다 메모리를 쓰고 context switch가 늘어나는 비용도 함께 생깁니다(이 실습에서는 측정하지 않았습니다).

측정이 끝나면 pool 크기를 기본값으로 되돌립니다.

```bash
docker compose up -d --wait api
```

## 부록. 실무에서 얻는 것

COUNT API의 위험은 latency 그래프에 나타나기 전에 계산할 수 있습니다. `pg_stat_statements`의 `mean_exec_time`과 DB vCPU 수로 처리 한계를 구하고, 현재 RPS가 그 한계의 몇 %인지 보면 됩니다. 이 실습에서 40 RPS는 한계의 78%였지만 latency는 10 RPS와 같았습니다. latency가 변하지 않는다는 사실은 여유가 있다는 근거가 되지 못합니다.

처리 한계를 넘은 뒤 API 쪽에서 바꿀 수 있는 설정은 대부분 증상만 옮깁니다. pool을 늘리면 대기가 API에서 DB로 옮겨 가고, API 인스턴스를 늘리면 DB에 도착하는 동시 실행 수만 늘어납니다. timeout을 줄이면 사용자는 빨리 실패하지만 DB는 포기된 요청을 계속 실행합니다. 처리 한계를 올리는 방법은 호출당 비용을 줄이거나([시나리오 3](./3-counter-table.md)) DB CPU를 늘리는 것뿐입니다.

COUNT와 단건 조회가 같은 pool을 쓰면 비싼 API 하나가 서비스 전체의 latency를 결정합니다. COUNT처럼 호출당 비용이 큰 API를 바로 고칠 수 없다면, 그 API만 별도 pool이나 동시 실행 수 제한(semaphore)으로 묶어 대기가 다른 API로 번지지 않게 하는 방법도 있습니다. 이 방법은 이 실습에서 측정하지 않았습니다.

## 참고 문서

1. [PostgreSQL 16 문서: pg_stat_statements](https://www.postgresql.org/docs/16/pgstatstatements.html)
2. [asyncpg 문서: Connection Pools](https://magicstack.github.io/asyncpg/current/api/index.html#connection-pools)
3. [Little's Law (Wikipedia)](https://en.wikipedia.org/wiki/Little%27s_law)
