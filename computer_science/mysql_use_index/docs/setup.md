# 실습 환경 준비

MySQL 8.4.7 컨테이너 하나를 docker compose로 띄웁니다. 시나리오 문서의 명령은 모두 이 workspace 루트(`computer_science/mysql_use_index`)에서 실행합니다.

## 준비물

| 항목 | 용도 |
| --- | --- |
| Docker와 docker compose v2 | MySQL 컨테이너 실행 |
| 디스크 여유 2GB | `orders` 테이블 약 740MB와 redo log |
| 브라우저 | `viz/index.html` 3D 자료. three.js를 CDN에서 불러오므로 인터넷 연결이 필요합니다 |

## 구성

`compose.yaml`은 buffer pool을 256MB로 제한합니다. `orders`의 PRIMARY가 560MB라 테이블 전체가 메모리에 올라가지 않고, 큰 B+Tree를 읽는 쿼리는 두 번째 실행에서도 디스크를 읽습니다. 메모리가 넉넉한 개발 장비에서 운영 DB의 조건을 흉내 내려는 설정입니다.

| 설정 | 값 | 이유 |
| --- | --- | --- |
| `innodb-buffer-pool-size` | `256M` | PRIMARY(560MB)보다 작게 잡아 디스크 읽기 차이를 드러냄 |
| `innodb-buffer-pool-load-at-startup` | `OFF` | 재시작 뒤 buffer pool이 비어 있어야 cold 측정이 매번 같음 |
| `innodb-buffer-pool-dump-at-shutdown` | `OFF` | 위와 같은 이유 |
| `cpus` | `2.0` | 호스트 코어 수와 무관하게 비슷한 시간이 나오도록 제한 |
| 호스트 포트 | `13306` | 로컬 MySQL(3306)과 겹치지 않게 함 |

## 기동

저장소 루트에서 workspace로 이동해 컨테이너를 띄우고, 시드가 끝나 healthcheck가 통과할 때까지 기다립니다.

```bash
cd computer_science/mysql_use_index
docker compose up -d --wait
```

MySQL이 처음 뜰 때 `db/init.sql`이 `orders`에 200만 행을 넣고 인덱스 4개를 만든 뒤 `ANALYZE TABLE`까지 실행합니다. 4코어 장비에서 약 1분 걸렸습니다. healthcheck는 시드 마지막에 만드는 `seed_done` 테이블을 확인하므로, `--wait`가 끝났다면 시드도 끝난 상태입니다.

## 데이터

`orders`는 주문 테이블이고, `id`와 `created_at`이 함께 증가합니다. 시나리오 2의 핵심 조건이 이 상관관계입니다.

| 컬럼 | 값 |
| --- | --- |
| `id` | 1부터 2,000,000까지 |
| `created_at` | `2026-01-01 00:00:00`부터 15초 간격. 마지막 행은 `2026-12-14 05:20:00` |
| `customer_id` | 1부터 100,000까지 고르게 분포. 고객 한 명당 20행 |
| `status` | `paid` 1,599,000행, `cancelled`와 `shipped` 각 200,000행, `refund_requested` 1,000행 |
| `memo` | 220바이트 padding. 행 하나를 약 300바이트로 만들어 PRIMARY를 키움 |

## 동작 확인

행 수와 인덱스 크기를 확인합니다. `mysql` 클라이언트는 명령줄에 비밀번호를 쓰면 stderr로 경고를 내므로 `2>/dev/null`로 가립니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
SELECT COUNT(*) FROM orders;
SELECT index_name, stat_value AS pages, ROUND(stat_value * 16 / 1024) AS size_mb
FROM mysql.innodb_index_stats
WHERE database_name = 'shop' AND table_name = 'orders' AND stat_name = 'size';" 2>/dev/null
```

```text
+----------+
| COUNT(*) |
+----------+
|  2000000 |
+----------+
+--------------------+-------+---------+
| index_name         | pages | size_mb |
+--------------------+-------+---------+
| PRIMARY            | 35840 |     560 |
| idx_created_at     |  2661 |      42 |
| idx_customer       |  2468 |      39 |
| idx_status         |  2725 |      43 |
| idx_status_created |  3431 |      54 |
+--------------------+-------+---------+
```

`pages`는 인덱스에 할당된 전체 page 수입니다. leaf page만 세면(`stat_name = 'n_leaf_pages'`) PRIMARY 35,719, `idx_created_at` 2,278, `idx_customer` 2,156, `idx_status` 2,378, `idx_status_created` 2,994입니다.

## measure.sh 사용법

시나리오 문서의 측정은 모두 [`measure.sh`](../measure.sh)로 합니다. 쿼리를 실행하고 결과 뒤에 표 두 개를 붙입니다.

```bash
./measure.sh --cold "SELECT COUNT(*) FROM orders"
```

| 출력 | 출처 | 뜻 |
| --- | --- | --- |
| `elapsed_ms` | 쿼리 앞뒤의 `NOW(6)` 차이 | 서버 안에서 잰 실행 시간 |
| `page_requests` | `Innodb_buffer_pool_read_requests` 증가분 | InnoDB가 buffer pool에 page를 요청한 횟수. 메모리에 있던 page도 포함 |
| `disk_reads` | `Innodb_pages_read` 증가분 | 디스크에서 실제로 읽은 page 수. page 하나는 16KB |
| `Handler_read_*` | session status | executor가 InnoDB에 행을 요청한 횟수 |

`--cold`는 측정 전에 MySQL을 재시작해 buffer pool을 비웁니다. 재시작 직후의 첫 쿼리는 data dictionary를 읽는 비용이 섞여 `Handler_read_key`가 40여 회, `disk_reads`가 수십 page 더 나옵니다. `page_requests`와 `disk_reads`는 서버 전체 카운터라서 다른 세션이 쿼리를 실행하는 중이면 값이 섞입니다.

## 정리

컨테이너와 데이터 볼륨을 함께 지웁니다.

```bash
docker compose down -v
```
