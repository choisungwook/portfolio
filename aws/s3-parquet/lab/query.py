"""같은 쿼리를 CSV, CSV.gz, Parquet에 던져 결과와 비용을 비교한다. 사용: uv run query.py."""

import pyarrow.compute as pc
import pyarrow.parquet as pq

from common import BUCKET, QueryResult, arrow_s3, run_query

FILES = ["events.csv", "events.csv.gz", "events.parquet", "shuffled.parquet"]
DAY = "event_time >= TIMESTAMP '2026-11-10' AND event_time < TIMESTAMP '2026-11-11'"
QUERIES = {
  "1 count": "SELECT count(*) FROM {f}",
  "2 one column": "SELECT round(sum(amount)) FROM {f}",
  "3 one day": f"SELECT count(*), round(sum(amount)) FROM {{f}} WHERE {DAY}",
  "4 user_id": "SELECT count(*), round(sum(amount)) FROM {f} WHERE user_id = 777777",
  "5 all columns": (
    "SELECT count(*), sum(order_id), max(event_time)::VARCHAR, min(country), min(status), sum(product_id), sum(quantity), "
    "round(sum(amount)), sum(user_id), max(session_id) FROM {f}"
  ),
}


def write_shuffled() -> None:
  """events.parquet과 같은 행을 session_id 순서로 다시 쓴다. 시간 순서가 무작위로 섞인다."""
  table = pq.read_table(f"{BUCKET}/events.parquet", filesystem=arrow_s3())
  table = table.take(pc.sort_indices(table["session_id"]))
  pq.write_table(table, f"{BUCKET}/shuffled.parquet", filesystem=arrow_s3(), compression="zstd", row_group_size=500_000)


def print_row(name: str, file: str, result: QueryResult) -> None:
  """한 줄을 출력한다."""
  print(f"{name:<15}{file:<18}{result.get:>5}{result.mib:>9.1f}{result.seconds:>8.2f}  {result.row_groups}")


def compare(name: str, sql: str) -> None:
  """파일 네 개의 결과가 같은지 확인하며 비용을 출력한다."""
  expected = None
  for file in FILES:
    result = run_query(sql.format(f=f"'s3://{BUCKET}/{file}'"))
    expected = expected or result.value
    if result.value != expected:
      raise AssertionError(f"{file}의 결과 {result.value}가 {expected}와 다릅니다")
    print_row(name, file, result)
  print(f"  -> {expected[0]}")


def main() -> None:
  """모든 쿼리를 실행한다."""
  write_shuffled()
  print(f"{'query':<15}{'file':<18}{'GET':>5}{'MiB':>9}{'sec':>8}  row groups")
  for name, sql in QUERIES.items():
    compare(name, sql)


if __name__ == "__main__":
  main()
