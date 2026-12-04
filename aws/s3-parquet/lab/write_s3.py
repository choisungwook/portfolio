"""주문 이벤트를 S3에 올린다. 사용: uv run write_s3.py {parquet|collect|csv} <행 수> <key>."""

import resource
import sys
import time

import pyarrow as pa
import pyarrow.csv as pc
import pyarrow.parquet as pq

from common import BUCKET, arrow_s3, ensure_bucket, s3_client
from events import SCHEMA, batches


def write_parquet(rows: int, path: str) -> None:
  """배치 하나를 row group 하나로 쓰고 바로 버린다."""
  with pq.ParquetWriter(path, SCHEMA, filesystem=arrow_s3(), compression="zstd") as writer:
    for batch in batches(rows):
      writer.write_batch(batch)


def write_collect(rows: int, path: str) -> None:
  """모든 배치를 메모리에 모은 뒤 한 번에 쓴다. 비교용이다."""
  table = pa.Table.from_batches(batches(rows))
  pq.write_table(table, path, filesystem=arrow_s3(), compression="zstd", row_group_size=500_000)


def write_csv(rows: int, path: str) -> None:
  """같은 행을 CSV로 쓴다. key가 .gz로 끝나면 gzip으로 압축한다."""
  compression = "gzip" if path.endswith(".gz") else None
  with arrow_s3().open_output_stream(path, compression=compression) as stream, pc.CSVWriter(stream, SCHEMA) as writer:
    for batch in batches(rows):
      writer.write_batch(batch)


def main() -> None:
  """쓰고 나서 크기, part 수, 최대 메모리를 출력한다."""
  mode, rows, key = sys.argv[1], int(sys.argv[2]), sys.argv[3]
  ensure_bucket()
  started = time.perf_counter()
  {"parquet": write_parquet, "collect": write_collect, "csv": write_csv}[mode](rows, f"{BUCKET}/{key}")
  seconds = time.perf_counter() - started
  head = s3_client().head_object(Bucket=BUCKET, Key=key)
  peak_mib = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024 / 1024
  print(f"{key}: {head['ContentLength'] / 1024 / 1024:.1f} MiB, ETag {head['ETag']}, {seconds:.1f}s, peak RSS {peak_mib:.0f} MiB")


if __name__ == "__main__":
  main()
