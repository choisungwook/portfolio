#!/usr/bin/env bash
# 쿼리 하나를 실행하고 실행 시간, InnoDB가 읽은 page 수, handler 호출 수를 함께 출력한다.
# 사용법: ./measure.sh [--cold] "<SQL>"
#   --cold: 실행 전에 MySQL을 재시작해 buffer pool을 비운다.
set -euo pipefail

if [[ "${1:-}" == "--cold" ]]; then
  shift
  docker compose restart mysql >/dev/null 2>&1
  docker compose up -d --wait >/dev/null 2>&1
fi

SQL="${1:?SQL이 필요합니다}"
SQL="${SQL%;}"

docker compose exec -T mysql mysql -uroot -proot shop -t 2>/dev/null <<SQL_EOF
SELECT variable_value INTO @disk0 FROM performance_schema.global_status WHERE variable_name = 'Innodb_pages_read';
SELECT variable_value INTO @logical0 FROM performance_schema.global_status WHERE variable_name = 'Innodb_buffer_pool_read_requests';
FLUSH STATUS;
SET @t0 = NOW(6);
${SQL};
SELECT
  ROUND(TIMESTAMPDIFF(MICROSECOND, @t0, NOW(6)) / 1000, 1) AS elapsed_ms,
  (SELECT variable_value FROM performance_schema.global_status WHERE variable_name = 'Innodb_buffer_pool_read_requests') - @logical0 AS page_requests,
  (SELECT variable_value FROM performance_schema.global_status WHERE variable_name = 'Innodb_pages_read') - @disk0 AS disk_reads;
SELECT variable_name, variable_value FROM performance_schema.session_status
WHERE variable_name IN ('Handler_read_first', 'Handler_read_key', 'Handler_read_next', 'Handler_read_rnd_next', 'Sort_rows') AND variable_value > 0;
SQL_EOF
