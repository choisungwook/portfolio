# 실습 환경 준비

**목차**

- [준비물](#준비물)
- [컨테이너 구성](#컨테이너-구성)
- [기동](#기동)
- [실습 데이터 구조](#실습-데이터-구조)
- [동작 확인](#동작-확인)
- [measure.sh 사용법](#measuresh-사용법)
- [정리](#정리)

이 핸즈온은 MySQL 8.4.7 컨테이너 하나를 Docker Compose로 띄워 진행합니다. 이후 문서에 나오는 명령은 모두 이 workspace 루트(`computer_science/mysql_use_index`)에서 실행합니다.

## 준비물

| 항목 | 용도 |
| --- | --- |
| Docker와 docker compose v2 | MySQL 컨테이너 실행 |
| 디스크 여유 2GB | `orders` 테이블(약 740MB)과 트랜잭션 복구용 로그(redo log) 저장 |
| 브라우저 | `viz/index.html` 시각화 자료 열람. 외부 라이브러리가 없어 인터넷 연결 없이 열림 |

## 컨테이너 구성

`compose.yaml`은 MySQL의 기본 스토리지 엔진인 InnoDB의 메모리 캐시(buffer pool)를 256MB로 제한합니다. 실습용 `orders` 테이블의 기본 데이터 영역(PRIMARY)은 560MB이므로 테이블 전체가 메모리에 올라가지 않습니다. 그 결과 테이블 전체를 읽는 쿼리는 두 번째 실행에서도 디스크 I/O가 발생하며, 메모리가 넉넉한 로컬 개발 환경에서도 운영 DB와 유사한 디스크 읽기 차이를 재현할 수 있습니다.

| 설정 | 값 | 이유 |
| --- | --- | --- |
| `innodb-buffer-pool-size` | `256M` | 테이블 본체(PRIMARY, 560MB)보다 작게 잡아 디스크 읽기 차이를 드러냄 |
| `innodb-buffer-pool-load-at-startup` | `OFF` | 재시작 직후 메모리 캐시를 비워 두어 cold 측정을 매번 같은 조건으로 재현 |
| `innodb-buffer-pool-dump-at-shutdown` | `OFF` | 종료 시 캐시 목록을 저장하지 않아 재시작 후 자동 복원을 방지 |
| `cpus` | `2.0` | 호스트 CPU 코어 수와 무관하게 비슷한 실행 시간이 나오도록 제한 |
| 호스트 포트 | `13306` | 로컬에 설치된 기본 MySQL 포트(3306)와 충돌 방지 |

## 기동

저장소 루트에서 workspace 디렉터리로 이동해 컨테이너를 띄우고, 초기 데이터 생성과 healthcheck가 통과할 때까지 기다립니다.

```bash
cd computer_science/mysql_use_index
docker compose up -d --wait
```

MySQL이 처음 기동되면 `db/init.sql`이 실행되어 `orders` 테이블에 200만 행을 삽입하고 Secondary Index 4개를 생성합니다. 이어서 optimizer가 실행 계획을 세울 때 참고하는 통계 정보를 갱신하도록 `ANALYZE TABLE`까지 자동으로 마치며, 4코어 장비 기준으로 약 1분 걸립니다. 컨테이너의 healthcheck는 시드 스크립트의 마지막 단계에서 생성하는 `seed_done` 테이블의 존재를 확인하므로, `--wait` 명령이 끝나면 데이터 준비도 완료된 상태입니다.

## 실습 데이터 구조

`orders`는 주문 테이블이며, 기본 키인 `id`가 증가할수록 주문 시각인 `created_at`도 함께 증가합니다. 시나리오 2에서 optimizer의 추정이 크게 어긋나는 핵심 원인이 바로 이 두 컬럼의 상관관계입니다.

| 컬럼 | 값 |
| --- | --- |
| `id` | 1부터 2,000,000까지 순차 증가하는 기본 키(PRIMARY KEY) |
| `created_at` | `2026-01-01 00:00:00`부터 15초 간격으로 증가. 마지막 행은 `2026-12-14 05:20:00` |
| `customer_id` | 1부터 100,000까지 균등 분포. 고객 한 명당 20행 |
| `status` | `paid` 1,599,000행, `cancelled`와 `shipped` 각 200,000행, `refund_requested` 1,000행 |
| `memo` | 220바이트 고정 길이 문자열. 행 크기를 약 300바이트로 키워 테이블 전체 용량(PRIMARY)을 560MB 수준으로 확보 |

## 동작 확인

컨테이너가 올라왔다면 전체 행 수와 각 인덱스의 크기를 확인합니다. `mysql` 클라이언트는 명령줄에 비밀번호를 직접 전달하면 stderr로 보안 경고를 출력하므로, 결과를 깔끔하게 보기 위해 `2>/dev/null`로 경고만 가립니다.

```bash
docker compose exec -T mysql mysql -uroot -proot shop -t -e "
SELECT COUNT(*) FROM orders;
SELECT index_name, stat_value AS pages, ROUND(stat_value * 16 / 1024) AS size_mb
FROM mysql.innodb_index_stats
WHERE database_name = 'shop' AND table_name = 'orders' AND stat_name = 'size';" 2>/dev/null
```

정상적으로 시드가 끝났다면 200만 행과 인덱스 5개(PRIMARY 1개, Secondary Index 4개)의 page 수 및 용량이 출력됩니다.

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

InnoDB는 데이터를 16KB 크기의 블록 단위인 **page**로 관리합니다. 위 표의 `pages`는 각 인덱스에 할당된 전체 page 수입니다. 트리에서 실제 데이터가 저장된 말단 블록(leaf page)만 따로 세면(`stat_name = 'n_leaf_pages'`) PRIMARY 35,719개, `idx_created_at` 2,278개, `idx_customer` 2,156개, `idx_status` 2,378개, `idx_status_created` 2,994개입니다.

## measure.sh 사용법

[`measure.sh`](../measure.sh)는 SQL 실행 전후의 시각과 MySQL 서버 전체의 누적 읽기 통계를 비교합니다. 두 시각의 차이로 실행 시간(`elapsed_ms`)을 구하고, 누적값의 차이로 버퍼 풀에 페이지를 요청한 횟수(`page_requests`)와 디스크에서 읽어 온 페이지 수(`disk_reads`)를 구합니다. 예를 들어 페이지 읽기 누적값이 1,000에서 1,165로 늘었다면 그동안 165장을 읽어 온 셈입니다.

![SQL 실행 전후의 시각과 누적 읽기 통계를 비교하는 예시](../imgs/measure-sh.png)

아래는 `measure.sh`에서 측정에 쓰는 SQL을 발췌한 코드입니다. 셸은 `${SQL}` 자리에 측정할 쿼리를 넣습니다. 그림의 시각과 누적값은 계산을 보여 주기 위한 예시입니다.

**실행 시간**은 쿼리 직전에 `NOW(6)`으로 읽은 시각을 세션 변수 `@t0`에 저장해 계산합니다. 쿼리가 끝난 뒤 다음 `SELECT`가 시작될 때까지의 차이를 `TIMESTAMPDIFF`로 구하면 예시에서는 12,200마이크로초입니다. 1,000으로 나누고 소수 첫째 자리까지 반올림한 `elapsed_ms`는 12.2ms입니다.

**읽어 온 페이지 수**는 `performance_schema.global_status`에서 `VARIABLE_NAME`이 `Innodb_pages_read`인 행을 두 번 읽어 구합니다. 실행 전의 `VARIABLE_VALUE`를 세션 변수 `@disk0`에 저장합니다. 실행 후 누적값 1,165에서 저장한 1,000을 빼면 `disk_reads`는 165입니다.

![measure.sh에서 시작 시각과 경과 시간을 계산하는 코드 및 페이지 누적값 비교](../imgs/measure-code.png)

아래 명령으로 전체 주문 수를 세는 쿼리를 측정합니다.

```bash
./measure.sh --cold "SELECT COUNT(*) FROM orders"
```

출력 표의 각 항목은 서로 다른 계층의 비용을 보여 줍니다.

| 출력 | 출처 | 의미 |
| --- | --- | --- |
| `elapsed_ms` | 쿼리 실행 전후의 `NOW(6)` 차이 | MySQL 서버 내부에서 측정한 실행 시간(ms) |
| `page_requests` | `Innodb_buffer_pool_read_requests` 증가분 | InnoDB가 buffer pool에 page를 요청한 총횟수. 메모리 캐시에서 바로 찾은 요청도 포함 |
| `disk_reads` | `Innodb_pages_read` 증가분 | 메모리에 없어 디스크에서 실제로 읽어 들인 16KB page 수 |
| `Handler_read_*` | 세션 상태 변수 | MySQL 실행 엔진(executor)이 스토리지 엔진(InnoDB)에 행을 요청한 횟수 |

`--cold` 옵션을 붙이면 측정 직전에 MySQL 컨테이너를 재시작해 이전 실행의 버퍼 풀 캐시 영향을 줄입니다. 재시작 직후 첫 쿼리에는 테이블 정의 등 메타데이터(data dictionary)를 읽어 오는 초기 비용이 함께 포함되므로 `Handler_read_key`가 약 40회, `disk_reads`가 수십 page 정도 더 높게 측정됩니다. 또한 `page_requests`와 `disk_reads`는 서버 전체 누적 카운터이므로, 측정 중 다른 세션에서 쿼리를 동시에 실행하면 값이 섞일 수 있습니다.

## 정리

실습을 마친 뒤 컨테이너와 데이터 볼륨을 함께 삭제하려면 다음 명령을 실행합니다.

```bash
docker compose down -v
```
