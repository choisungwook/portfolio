"""CSV를 날짜별 Parquet으로 바꾸고 파티션 필터를 확인한다. 사용: uv run partition.py."""

from common import BUCKET, duckdb_s3, run_query, s3_client

SOURCE = f"s3://{BUCKET}/events.csv"
TARGET = f"s3://{BUCKET}/by_date"
COPY = f"""
COPY (SELECT *, strftime(event_time, '%Y-%m-%d') AS event_date FROM '{SOURCE}' ORDER BY event_time)
TO '{TARGET}' (FORMAT parquet, COMPRESSION zstd, PARTITION_BY (event_date), OVERWRITE_OR_IGNORE)
"""
FILES = f"read_parquet('{TARGET}/**/*.parquet', hive_partitioning = true, hive_types = {{event_date: DATE}})"


def main() -> None:
  """변환하고 객체 목록과 쿼리 비용을 출력한다."""
  duckdb_s3().execute(COPY)
  pages = s3_client().get_paginator("list_objects_v2").paginate(Bucket=BUCKET, Prefix="by_date/")
  objects = [item for page in pages for item in page["Contents"]]
  print(f"objects {len(objects)}, total {sum(item['Size'] for item in objects) / 1024 / 1024:.1f} MiB")
  print(f"first {objects[0]['Key']} {objects[0]['Size'] / 1024 / 1024:.1f} MiB")
  for name, where in (("event_date filter", "event_date = DATE '2026-11-10'"), ("user_id filter", "user_id = 777777")):
    result = run_query(f"SELECT count(*), round(sum(amount)) FROM {FILES} WHERE {where}")
    print(f"{name:<18} GET {result.get:>3}  {result.mib:>5.1f} MiB  {result.seconds:.2f}s  {result.value[0]}")


if __name__ == "__main__":
  main()
