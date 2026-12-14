# 1. 인덱스를 타는 COUNT도 호출마다 매칭된 인덱스 항목을 전부 읽는다

## 이 시나리오의 목표

| 항목 | 내용 |
| --- | --- |
| 기능 | PostgreSQL이 `WHERE` 조건이 있는 `count(*)`를 Index Only Scan으로 실행할 때 읽는 양 |
| 쓰는 도구 | `EXPLAIN (ANALYZE, BUFFERS)`, `VACUUM` |
| 입력 | `posts` 200만 행, `board_id`별 50만 행, `idx_posts_board_id` 인덱스 |
| 작업 | 1. 실행 계획과 buffer 수 확인, 2. 행 수정 후 Heap Fetches 증가 확인, 3. VACUUM 뒤 복구 확인 |
| 달성할 것 | COUNT 한 번의 비용이 결과 행 1개가 아니라 매칭된 인덱스 항목 수에 비례하고, visibility map 상태에 따라 수십 배까지 달라진다는 근거를 수치로 확보 |

## 인덱스는 시작 위치를 찾아 줄 뿐, 개수는 세어 주지 않는다

도서관 색인 카드를 떠올리면 동작이 같습니다. "board 1" 칸이 어디서 시작하는지는 색인이 바로 알려 주지만, 그 칸에 카드가 몇 장 있는지 알려면 끝까지 넘겨 봐야 합니다. B-tree 인덱스도 `board_id = 1`인 첫 leaf 항목까지는 몇 page만 읽고 내려가지만, 그 뒤로는 조건이 끝날 때까지 leaf page를 옆으로 따라가며 항목을 하나씩 셉니다. 결과는 숫자 한 개인데, 읽는 양은 매칭된 항목 50만 개입니다.

PostgreSQL이 이 개수를 미리 저장해 두지 않는 이유는 MVCC(Multi-Version Concurrency Control)입니다. 같은 순간에도 트랜잭션마다 보이는 행이 다르므로 "board 1의 행 수"라는 값이 하나로 정해지지 않습니다. 그래서 `count(*)`는 실행할 때마다 지금 트랜잭션에 보이는 행을 직접 셉니다.

이 시나리오가 다루는 범위와 다루지 않는 범위는 다음과 같습니다.

- 다루는 것: 조건에 맞는 행이 많을 때 인덱스가 있어도 COUNT 비용이 줄지 않는 이유, Index Only Scan이 heap을 다시 읽게 되는 조건
- 다루지 않는 것: 인덱스가 없을 때의 Seq Scan 비용, parallel query로 COUNT를 나눠 실행하는 경우(이 실습은 끔. 이유는 [측정 환경 결정](../knowledge/decisions/2026-12-measurement-setup.md))

### 용어

| 용어 | 뜻 | 이 실습의 예 |
| --- | --- | --- |
| Index Only Scan | 테이블(heap)을 읽지 않고 인덱스 항목만으로 결과를 만드는 실행 방식. 조건 컬럼과 출력 컬럼이 모두 인덱스에 있을 때 고를 수 있음 | `Index Only Scan using idx_posts_board_id on posts` |
| heap | 행을 저장하는 테이블 데이터 파일 | `posts` 테이블, 약 123MB(15,687 page) |
| visibility map | heap page마다 "모든 행이 모든 트랜잭션에 보인다(all-visible)"를 표시하는 bitmap. VACUUM이 갱신함 | `VACUUM ANALYZE posts` 직후 모든 page가 all-visible |
| Heap Fetches | Index Only Scan이 visibility map에서 all-visible이 아닌 page를 만나 heap을 직접 읽어 행이 보이는지 확인한 횟수 | 시드 직후 0, UPDATE 뒤 600,000 |
| buffer | PostgreSQL이 8KB page 단위로 읽는 단위. `shared hit`는 shared buffers에서, `shared read`는 OS에서 읽은 page 수 | COUNT 한 번에 `shared hit=424` |

## 호출당 비용이 매칭 행 수에 비례하면 호출 수가 곧 DB 부하가 된다

COUNT 한 번이 page 424개와 50만 항목 비교를 쓴다면, 이 API를 초당 50번 부르면 DB는 초당 2,500만 항목을 셉니다. 단건 조회는 호출이 늘어도 호출당 비용이 page 몇 개로 고정되지만, COUNT는 호출당 비용 자체가 크고 데이터가 늘수록 더 커집니다. 개발 환경에서 수 ms로 끝나던 COUNT가 운영에서 문제가 되는 것은 쿼리가 느려져서가 아니라 이 큰 호출당 비용에 호출 수가 곱해지기 때문입니다. 호출 수를 늘리면 실제로 무슨 일이 생기는지는 [시나리오 2](./2-load-grows-with-calls.md)에서 확인합니다.

## 컴포넌트 역할

| 컴포넌트 | 역할 |
| --- | --- |
| `posts` | 게시글 200만 행. `board_id`는 1부터 4까지 50만 행씩 |
| `idx_posts_board_id` | `board_id` 단일 컬럼 B-tree 인덱스. PostgreSQL 13부터 같은 key를 묶어 저장하는 deduplication 덕분에 200만 항목이 13MB(1,695 page)에 들어감 |
| visibility map | Index Only Scan이 heap을 읽지 않아도 되는지 page 단위로 판단하는 근거 |
| `EXPLAIN (ANALYZE, BUFFERS)` | 추정만 하는 `EXPLAIN`과 달리 쿼리를 실행하고 노드별 행 수, 시간, buffer 수를 출력 |

## 흐름

Index Only Scan이 인덱스 항목 하나를 셀 때마다 heap을 읽을지 결정하는 흐름입니다.

```mermaid
flowchart TD
  A["B-tree에서<br/>board_id = 1 첫 항목 탐색"] --> B["다음 인덱스 항목"]
  B --> C{"heap page가<br/>all-visible인가?"}
  C -- "예: heap 읽지 않음" --> D["count + 1"]
  C -- "아니오" --> E["Heap Fetch:<br/>heap page를 읽어<br/>행 버전이 보이는지 확인"]
  E --> D
  D --> F{"board_id = 1<br/>항목이 남았나?"}
  F -- "예" --> B
  F -- "아니오" --> G["결과 행 1개 반환"]
```

## 실습

[실습 환경 준비](./setup.md)로 컨테이너를 띄운 상태에서 workspace 루트에서 실행합니다. 이 시나리오의 3단계는 데이터를 바꾸므로 마지막 단계에서 데이터를 새로 만듭니다.

### 1. COUNT 실행 계획과 호출당 읽는 buffer 수 확인

API가 실행하는 쿼리와 같은 COUNT를 `EXPLAIN (ANALYZE, BUFFERS)`로 두 번 실행합니다. 첫 번째는 page를 디스크에서 읽고, 두 번째는 shared buffers에서 읽습니다.

```bash
for i in 1 2; do
  docker compose exec -T postgres psql -U app -d board -c \
    "EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM posts WHERE board_id = 1;"
done
```

두 번째 실행의 출력입니다. 시간은 실행마다 달라집니다.

```text
 Aggregate  (cost=11691.09..11691.10 rows=1 width=8) (actual time=68.569..68.571 rows=1 loops=1)
   Buffers: shared hit=424
   ->  Index Only Scan using idx_posts_board_id on posts  (cost=0.43..10441.75 rows=499733 width=0) (actual time=0.039..38.763 rows=500000 loops=1)
         Index Cond: (board_id = 1)
         Heap Fetches: 0
         Buffers: shared hit=424
 Planning:
   Buffers: shared hit=85
 Planning Time: 0.328 ms
 Execution Time: 68.627 ms
```

- `rows=500000`: 결과는 1행이지만 Index Only Scan 노드는 인덱스 항목 50만 개를 넘겼습니다. Aggregate 노드가 이 50만 개를 받아 하나씩 셉니다.
- `Buffers: shared hit=424`: 인덱스 1,695 page 중 board 1 구간인 424 page를 읽었습니다. 첫 실행은 같은 위치에 `shared read=424`가 찍힙니다.
- `Heap Fetches: 0`: `db/init.sql`이 마지막에 `VACUUM ANALYZE`를 실행해 모든 heap page가 all-visible이므로 heap을 한 번도 읽지 않았습니다.
- `Execution Time: 68.627 ms`: `EXPLAIN ANALYZE`가 노드마다 시간을 재는 오버헤드가 포함된 값입니다. 같은 쿼리를 API로 실행하면 `pg_stat_statements` 기준 평균 약 19.5ms였습니다([시나리오 2](./2-load-grows-with-calls.md)).

### 2. 행을 수정해 visibility map을 깨고 Heap Fetches 증가 확인

autovacuum이 끼어들지 않도록 `posts`에서만 autovacuum을 끈 뒤 board 1의 행 10만 개(board 1의 20%)를 UPDATE합니다. PostgreSQL의 UPDATE는 행을 제자리에서 고치지 않고 새 버전을 쓰므로, 고친 행이 있는 heap page는 visibility map에서 all-visible 표시를 잃습니다.

```bash
docker compose exec -T postgres psql -U app -d board \
  -c "ALTER TABLE posts SET (autovacuum_enabled = false);" \
  -c "UPDATE posts SET title = title || '-edited' WHERE board_id = 1 AND id % 10 = 0;"
docker compose exec -T postgres psql -U app -d board -c \
  "EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM posts WHERE board_id = 1;"
```

```text
UPDATE 100000
 Aggregate  (cost=15422.55..15422.56 rows=1 width=8) (actual time=222.593..222.594 rows=1 loops=1)
   Buffers: shared hit=1077 read=15943 dirtied=15784 written=14012
   ->  Index Only Scan using idx_posts_board_id on posts  (cost=0.43..14106.87 rows=526270 width=0) (actual time=0.120..198.944 rows=500000 loops=1)
         Index Cond: (board_id = 1)
         Heap Fetches: 600000
         Buffers: shared hit=1077 read=15943 dirtied=15784 written=14012
 Execution Time: 222.723 ms
```

인덱스 항목 수는 살아 있는 50만 개와 UPDATE 전 버전 10만 개를 합친 60만 개가 되었고, 그 60만 개 전부가 heap을 다시 읽었습니다(`Heap Fetches: 600000`). board 1의 행은 `id`가 4의 배수라 모든 heap page에 고르게 섞여 있어, 10만 행만 고쳐도 거의 모든 heap page가 all-visible을 잃었기 때문입니다. 읽은 buffer는 424에서 17,020(`1077 + 15943`)으로 약 40배, 실행 시간은 69ms에서 223ms로 늘었습니다. 읽은 page 대부분이 shared buffers(기본 128MB)에 없던 heap page라 `read`로 찍혔습니다. 결과 숫자는 그대로 500,000입니다.

### 3. VACUUM 뒤 복구 확인과 데이터 초기화

VACUUM이 dead tuple(UPDATE 전 행 버전)을 정리하고 visibility map을 다시 채우면 Heap Fetches가 0으로 돌아오는지 확인합니다.

```bash
docker compose exec -T postgres psql -U app -d board \
  -c "VACUUM posts;" -c "ALTER TABLE posts RESET (autovacuum_enabled);"
docker compose exec -T postgres psql -U app -d board -c \
  "EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM posts WHERE board_id = 1;" | grep -E "Heap|Buffers"
```

```text
   Buffers: shared hit=500
         Heap Fetches: 0
         Buffers: shared hit=500
   Buffers: shared hit=69 read=16
```

마지막 줄은 `grep`이 함께 잡은 Planning 구간의 buffer이므로 위의 두 `Buffers` 줄만 봅니다. Heap Fetches는 0으로 돌아왔지만 buffer는 424가 아니라 500입니다. UPDATE가 새 행 버전마다 인덱스 항목을 추가하면서 인덱스가 1,695 page에서 1,772 page로 커졌고, VACUUM은 죽은 항목을 지울 뿐 늘어난 page를 합치지 않기 때문입니다. 인덱스 크기는 `SELECT pg_relation_size('idx_posts_board_id') / 8192`로 확인할 수 있습니다. [시나리오 2](./2-load-grows-with-calls.md)는 처음 상태의 호출당 buffer 수를 기준으로 비교하므로 여기서 데이터를 새로 만듭니다.

```bash
docker compose down -v
docker compose up -d --build --wait
```

## 부록. 실무에서 얻는 것

`EXPLAIN`에 인덱스 이름이 찍힌 것만 보고 COUNT 쿼리를 "인덱스 탔으니 괜찮다"고 판단하면 안 되는 이유가 이 실습의 수치입니다. 봐야 할 값은 Index Only Scan 노드의 `rows`와 `Buffers`이고, 이 둘은 결과 행 수가 아니라 조건에 맞는 행 수를 따라갑니다. 지금 게시판에 50만 행이 있다면 1년 뒤 100만 행일 때 COUNT 한 번의 비용도 두 배가 됩니다.

Index Only Scan의 비용은 쓰기 패턴과 VACUUM 주기에도 묶여 있습니다. UPDATE와 INSERT가 잦은 테이블은 autovacuum이 따라오기 전까지 page가 all-visible이 아니므로, 같은 COUNT가 시간대에 따라 수십 배 느려질 수 있습니다. COUNT가 갑자기 느려졌다면 `Heap Fetches`와 `pg_stat_user_tables.last_autovacuum`을 함께 확인합니다.

## 참고 문서

1. [PostgreSQL 16 문서: Index-Only Scans and Covering Indexes](https://www.postgresql.org/docs/16/indexes-index-only-scans.html)
2. [PostgreSQL 16 문서: Visibility Map](https://www.postgresql.org/docs/16/storage-vm.html)
3. [PostgreSQL 16 문서: Using EXPLAIN](https://www.postgresql.org/docs/16/using-explain.html)
4. [PostgreSQL Wiki: Slow Counting](https://wiki.postgresql.org/wiki/Slow_Counting)
